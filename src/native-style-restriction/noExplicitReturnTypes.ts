import { ast, defineRule, nodeKinds, type AnyJsAstNode, type JsNodeByKind, type NodeKindSet } from "@biomejs/runtime/plugin";
import { editorRule, reporter, roots, type NativeSetting } from "./support.js";

const functions = nodeKinds("JS_FUNCTION_DECLARATION", "JS_FUNCTION_EXPORT_DEFAULT_DECLARATION",
  "JS_FUNCTION_EXPRESSION", "JS_ARROW_FUNCTION_EXPRESSION", "JS_METHOD_CLASS_MEMBER",
  "JS_METHOD_OBJECT_MEMBER", "JS_GETTER_CLASS_MEMBER", "JS_GETTER_OBJECT_MEMBER");
const references = nodeKinds("JS_REFERENCE_IDENTIFIER", "JS_STATIC_MEMBER_EXPRESSION", "JS_IDENTIFIER_ASSIGNMENT",
  "JS_IDENTIFIER_BINDING", "TS_IDENTIFIER_BINDING", "TS_TYPE_PARAMETER_NAME", "TS_LITERAL_ENUM_MEMBER_NAME",
  "JS_NAME", "JS_LITERAL_MEMBER_NAME");
const heritage = nodeKinds("TS_EXTENDS_CLAUSE", "TS_IMPLEMENTS_CLAUSE");
const declarationNames = nodeKinds("JS_VARIABLE_DECLARATOR", "JS_FUNCTION_DECLARATION", "JS_FUNCTION_EXPRESSION",
  "JS_FUNCTION_EXPORT_DEFAULT_DECLARATION", "JS_CLASS_DECLARATION", "JS_CLASS_EXPRESSION",
  "JS_CLASS_EXPORT_DEFAULT_DECLARATION");

type Implementation = JsNodeByKind[typeof functions extends NodeKindSet<infer K extends keyof JsNodeByKind> ? K : never];

function argumentCall(parent: AnyJsAstNode | undefined) {
  while (parent?.kind === "JS_PARENTHESIZED_EXPRESSION") parent = parent.parent;
  const call = parent?.kind === "JS_CALL_ARGUMENT_LIST" ? parent.parent?.parent : undefined;
  return call?.kind === "JS_CALL_EXPRESSION" ? call : undefined;
}

function binding(node: Implementation) {
  let current: AnyJsAstNode = node;
  for (let call = argumentCall(current.parent); call; call = argumentCall(current.parent)) current = call;
  let parent = current.parent;
  while (parent?.kind === "JS_PARENTHESIZED_EXPRESSION") parent = parent.parent;
  const declarator = parent?.kind === "JS_INITIALIZER_CLAUSE" ? parent.parent : undefined;
  return declarator?.kind === "JS_VARIABLE_DECLARATOR" && declarator.id?.kind === "JS_IDENTIFIER_BINDING"
    ? declarator : undefined;
}

function isLazy(node: Implementation) {
  if (!("parameters" in node) || node.parameters?.kind !== "JS_PARAMETERS" || node.parameters.items.length) return false;
  const callee = argumentCall(node.parent)?.callee;
  const name = callee?.kind === "JS_STATIC_MEMBER_EXPRESSION" ? callee.member?.text
    : callee?.kind === "JS_IDENTIFIER_EXPRESSION" ? callee.text : undefined;
  return name === "suspend" || name === "lazy";
}

// The Baseline counts every identifier outside the positions excluded here,
// including type names such as core.input, as a use that needs an annotation.
function valueName(node: AnyJsAstNode) {
  const { parent } = node;
  switch (node.kind) {
    case "JS_REFERENCE_IDENTIFIER":
      return parent?.kind !== "TS_REFERENCE_TYPE" || heritage.has(parent.parent?.parent) ? node.text : undefined;
    case "JS_IDENTIFIER_BINDING": return declarationNames.has(parent) ? undefined : node.text;
    case "JS_NAME":
      return parent?.kind === "TS_QUALIFIED_NAME" || parent?.kind === "TS_NAMED_TUPLE_TYPE_ELEMENT" ? node.text : undefined;
    case "JS_LITERAL_MEMBER_NAME":
      return parent?.kind === "TS_METHOD_SIGNATURE_TYPE_MEMBER" || (parent?.kind === "JS_PROPERTY_CLASS_MEMBER" &&
        parent.modifiers.some(({ kind }) => kind === "JS_ACCESSOR_MODIFIER")) ? node.text : undefined;
    case "JS_IDENTIFIER_ASSIGNMENT":
    case "TS_IDENTIFIER_BINDING":
    case "TS_TYPE_PARAMETER_NAME":
    case "TS_LITERAL_ENUM_MEMBER_NAME": return node.text;
  }
}

function className(node: Implementation) {
  if (!("modifiers" in node) || !node.modifiers.some(({ kind }) => kind === "JS_STATIC_MODIFIER")) return;
  const container = node.parent?.parent;
  if (container?.kind === "JS_CLASS_DECLARATION" || container?.kind === "JS_CLASS_EXPRESSION" ||
      container?.kind === "JS_CLASS_EXPORT_DEFAULT_DECLARATION") return container.id?.text;
}

function selfRecursive(node: Implementation, names: Set<string>, uses: readonly AnyJsAstNode[]) {
  const method = (node.kind === "JS_METHOD_CLASS_MEMBER" || node.kind === "JS_GETTER_CLASS_MEMBER") &&
    node.name?.kind === "JS_LITERAL_MEMBER_NAME" ? node.name.text : undefined;
  const owner = method ? className(node) : undefined;
  return uses.some((use) => {
    const value = valueName(use);
    if (value !== undefined && names.has(value)) return true;
    return method !== undefined && use.kind === "JS_STATIC_MEMBER_EXPRESSION" && use.member?.text === method &&
      (use.object?.kind === "JS_THIS_EXPRESSION" ||
        (owner !== undefined && use.object?.kind === "JS_IDENTIFIER_EXPRESSION" && use.object.text === owner));
  });
}

function topLevel(node: AnyJsAstNode) {
  return !node.ancestors().some(({ kind }) => kind === "JS_FUNCTION_BODY" || kind === "JS_BLOCK_STATEMENT" ||
    kind === "TS_MODULE_BLOCK" || kind === "JS_CLASS_MEMBER_LIST" ||
    kind === "JS_CASE_CLAUSE" || kind === "JS_DEFAULT_CLAUSE" || kind === "JS_IF_STATEMENT" ||
    kind === "JS_FOR_STATEMENT" || kind === "JS_FOR_OF_STATEMENT" || kind === "JS_FOR_IN_STATEMENT" ||
    kind === "JS_WHILE_STATEMENT" || kind === "JS_DO_WHILE_STATEMENT" || kind === "JS_LABELED_STATEMENT" ||
    kind === "JS_WITH_STATEMENT");
}

function onCycle(name: string, graph: Map<string, Set<string>>) {
  const pending = [...(graph.get(name) ?? [])];
  const seen = new Set<string>();
  while (pending.length) {
    const next = pending.pop()!;
    if (next === name) return true;
    if (seen.has(next)) continue;
    seen.add(next);
    pending.push(...(graph.get(next) ?? []));
  }
  return false;
}

export function configure(setting: NativeSetting) {
  const report = reporter("noExplicitReturnTypes", setting);
  return defineRule({
    query: ast(...roots),
    run(root) {
      const implementations = root.descendants(functions).map((node) => {
        const variable = binding(node);
        const id = "id" in node ? node.id?.text : undefined;
        const declaration = node.kind === "JS_FUNCTION_DECLARATION" ||
          node.kind === "JS_FUNCTION_EXPORT_DEFAULT_DECLARATION";
        const names = new Set([id, variable?.id?.text].filter((name) => name !== undefined));
        const bindingName = variable && topLevel(variable) ? variable.id?.text
          : declaration && topLevel(node) ? id : undefined;
        const annotation = "returnTypeAnnotation" in node ? node.returnTypeAnnotation : node.returnType;
        return { node, names, bindingName, annotation };
      });
      if (!implementations.some(({ annotation }) => annotation)) return;
      const top = implementations.filter(({ bindingName }) => bindingName !== undefined);
      const graph = new Map<string, Set<string>>();
      if (top.length <= 200) {
        for (const { node, bindingName } of top) {
          const name = bindingName!;
          const edges = graph.get(name) ?? new Set<string>();
          for (const reference of node.body?.descendants(references) ?? []) {
            const value = valueName(reference);
            if (value !== undefined) edges.add(value);
          }
          graph.set(name, edges);
        }
      }

      for (const { node, names, bindingName, annotation } of implementations) {
        if (!annotation || !node.body || isLazy(node)) continue;
        if (["TS_NEVER_TYPE", "TS_PREDICATE_RETURN_TYPE", "TS_ASSERTS_RETURN_TYPE"].includes(annotation.ty?.kind ?? "")) continue;
        if (selfRecursive(node, names, node.body.descendants(references)) ||
          (bindingName !== undefined && onCycle(bindingName, graph))) continue;
        report(annotation, "Remove the explicit return type and let it be inferred; pin a contract with a typed variable or `satisfies` at the return site instead.");
      }
    },
  });
}

export const noExplicitReturnTypes = editorRule("noExplicitReturnTypes", "warn", configure);
