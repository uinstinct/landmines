import type { AnyJsAstNode, SemanticRuleContext } from "@biomejs/runtime/plugin";
import { isTestSupportPath } from "../../test-support.js";
import { identifier, inlineFunction, memberName, unquote, unwrap } from "../correctness/correctness-helpers.js";

export function memberObject(node: AnyJsAstNode | undefined) {
  if (node?.kind === "JS_STATIC_MEMBER_EXPRESSION" || node?.kind === "JS_COMPUTED_MEMBER_EXPRESSION") {
    return unwrap(node.object);
  }
}

export function callRoot(node: AnyJsAstNode | undefined): string | undefined {
  node = unwrap(node);
  if (node?.kind === "JS_CALL_EXPRESSION") return callRoot(node.callee);
  if (node?.kind === "JS_TEMPLATE_EXPRESSION") return callRoot(node.tag);
  const object = memberObject(node);
  return identifier(node) ?? (object && callRoot(object));
}

export function callbackCall(node: AnyJsAstNode) {
  if (!inlineFunction(node)) return;
  const list = node.parent;
  const args = list?.parent;
  const call = args?.parent;
  if (call?.kind === "JS_CALL_EXPRESSION" && list?.kind === "JS_CALL_ARGUMENT_LIST") return call;
}

export function staticMethod(node: AnyJsAstNode | undefined, object: string, method: string) {
  node = unwrap(node);
  return node?.kind === "JS_STATIC_MEMBER_EXPRESSION" && identifier(unwrap(node.object)) === object &&
    memberName(node) === method;
}

export function isTestSupportFile(filename: string) {
  return isTestSupportPath(filename.replaceAll("\\", "/").split("/"));
}

export function reference(node: AnyJsAstNode | undefined) {
  node = unwrap(node);
  return node?.kind === "JS_IDENTIFIER_EXPRESSION" ? node.name :
    node?.kind === "JS_REFERENCE_IDENTIFIER" || node?.kind === "JS_IDENTIFIER_ASSIGNMENT" ? node : undefined;
}

export function chain(node: AnyJsAstNode | undefined) {
  const links: AnyJsAstNode[] = [];
  for (let current = unwrap(node); current; ) {
    links.push(current);
    if (current.kind === "JS_CALL_EXPRESSION") current = unwrap(current.callee);
    else if (current.kind === "JS_TEMPLATE_EXPRESSION" && current.tag) current = unwrap(current.tag);
    else current = memberObject(current);
  }
  return links;
}

export function parameters(node: AnyJsAstNode) {
  if (node.kind === "JS_ARROW_FUNCTION_EXPRESSION" || node.kind === "JS_FUNCTION_EXPRESSION" ||
      node.kind === "JS_FUNCTION_DECLARATION") {
    const parameters = node.parameters;
    return parameters?.kind === "JS_PARAMETERS" ? parameters.items : parameters ? [parameters] : [];
  }
  return [];
}

export function enclosingCallback(node: AnyJsAstNode, names: readonly string[]) {
  return node.ancestors().find((ancestor) => names.includes(callRoot(callbackCall(ancestor)?.callee) ?? ""));
}

export function unwrapValue(node: AnyJsAstNode | undefined) {
  node = unwrap(node);
  while (node?.kind === "TS_AS_EXPRESSION" || node?.kind === "TS_SATISFIES_EXPRESSION" ||
      node?.kind === "TS_NON_NULL_ASSERTION_EXPRESSION" || node?.kind === "TS_TYPE_ASSERTION_EXPRESSION") {
    node = unwrap(node.expression);
  }
  return node;
}

export function sameSyntax(a: AnyJsAstNode | undefined, b: AnyJsAstNode | undefined) {
  return a?.kind === b?.kind && a?.text === b?.text;
}

export function bindingOf(context: SemanticRuleContext, node: AnyJsAstNode | undefined) {
  const name = reference(node);
  return name && context.model.binding(name);
}

export function importedFrom(context: SemanticRuleContext, node: AnyJsAstNode | undefined) {
  const binding = bindingOf(context, node)?.syntax();
  const specifier = binding?.parent;
  let name: string | undefined;
  switch (specifier?.kind) {
    case "JS_NAMED_IMPORT_SPECIFIER": name = unquote(specifier.name?.text.trim()); break;
    case "JS_SHORTHAND_NAMED_IMPORT_SPECIFIER": name = binding?.text.trim(); break;
    case "JS_NAMESPACE_IMPORT_SPECIFIER": name = "*"; break;
    case "JS_DEFAULT_IMPORT_SPECIFIER": name = "default"; break;
    default: return;
  }
  const source = specifier.ancestors().find((ancestor) => ancestor.kind === "JS_IMPORT");
  const module = source?.importClause?.source;
  if (module?.kind === "JS_MODULE_SOURCE" && name) return { name, module: unquote(module.valueToken) ?? "" };
}

export function functionLike(node: AnyJsAstNode | undefined) {
  return node?.kind === "JS_FUNCTION_DECLARATION" || inlineFunction(node);
}

export function variableDeclaration(context: SemanticRuleContext, node: AnyJsAstNode | undefined) {
  return bindingOf(context, node)?.syntax().ancestors().find(
    (ancestor) => ancestor.kind === "JS_VARIABLE_DECLARATOR" || functionLike(ancestor),
  );
}

export function resolveConst(context: SemanticRuleContext, node: AnyJsAstNode | undefined) {
  let current = unwrapValue(node);
  for (let depth = 0; current && identifier(current) && depth < 5; depth++) {
    const binding = bindingOf(context, current);
    const declared = binding?.syntax().parent;
    if (declared?.kind === "JS_FUNCTION_DECLARATION") return declared;
    if (declared?.kind !== "JS_VARIABLE_DECLARATOR" || declared.parent?.parent?.kind !== "JS_VARIABLE_DECLARATION" ||
        declared.parent.parent.kindToken !== "const") break;
    const initializer = unwrapValue(declared.initializer?.expression);
    if (!initializer) break;
    current = initializer;
  }
  return current;
}
