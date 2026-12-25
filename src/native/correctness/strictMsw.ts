import {
  ast, defineRule, nodeKinds, type AnyJsAstNode, type Binding, type JsCallExpression, type SemanticModel,
} from "@biomejs/runtime/plugin";
import { inlineFunction, keyName, memberName, roots, stringValue, unquote, unwrap } from "./correctness-helpers.js";
import { reportCount } from "./correctness-settings-helpers.js";

const calls = nodeKinds("JS_CALL_EXPRESSION");
const starters = new Map([
  ["setupServer", "listen"],
  ["setupWorker", "start"],
  ["defineNetwork", "enable"],
]);
const unhandledOptions = new Set(["onUnhandledRequest", "onUnhandledFrame"]);
const networkOptions = new Set(["onUnhandledFrame"]);

function bindingOf(model: SemanticModel, node: AnyJsAstNode | undefined) {
  node = unwrap(node);
  if (node?.kind === "JS_IDENTIFIER_EXPRESSION" && node.name) return model.binding(node.name);
  if (node?.kind === "JS_REFERENCE_IDENTIFIER") return model.binding(node);
}

function factory(model: SemanticModel, node: JsCallExpression) {
  const callee = unwrap(node.callee);
  const isMember = callee?.kind === "JS_STATIC_MEMBER_EXPRESSION" || callee?.kind === "JS_COMPUTED_MEMBER_EXPRESSION";
  const binding = bindingOf(model, isMember ? callee.object : callee);
  if (!binding?.isImported()) return;
  const syntax = binding.syntax();
  const specifier = syntax.parent;
  const declaration = syntax.ancestors().find((ancestor) => ancestor.kind === "JS_IMPORT");
  const clause = declaration?.importClause;
  if (!clause || !("source" in clause) || clause.source?.kind !== "JS_MODULE_SOURCE" ||
      !/^msw(?:\/|$)/u.test(unquote(clause.source.valueToken) ?? "")) return;

  let name: string | undefined;
  if (isMember && specifier?.kind === "JS_NAMESPACE_IMPORT_SPECIFIER") {
    name = memberName(callee);
  } else if (!isMember && specifier?.kind === "JS_NAMED_IMPORT_SPECIFIER") {
    name = unquote(specifier.name?.text.trim());
  } else if (!isMember && specifier?.kind === "JS_SHORTHAND_NAMED_IMPORT_SPECIFIER") {
    name = syntax.text.trim();
  }
  return name && starters.has(name) ? name : undefined;
}

function initialValue(binding: Binding) {
  const declaration = binding.syntax().parent;
  return declaration?.kind === "JS_VARIABLE_DECLARATOR" ? unwrap(declaration.initializer?.expression) : undefined;
}

function assignments(binding: Binding) {
  return binding.allWrites().flatMap((reference) => {
    const assignment = reference.syntax().parent;
    if (assignment?.kind !== "JS_ASSIGNMENT_EXPRESSION") return [];
    const value = unwrap(assignment.right);
    return value ? [value] : [];
  });
}

function serverFactories(model: SemanticModel, receiver: AnyJsAstNode | undefined) {
  receiver = unwrap(receiver);
  const binding = bindingOf(model, receiver);
  const values = binding ? [initialValue(binding), ...assignments(binding)] : [receiver];
  const factories = values.flatMap((value) => {
    if (value?.kind !== "JS_CALL_EXPRESSION") return [];
    const name = factory(model, value);
    return name ? [{ name, call: value }] : [];
  });
  return { binding, factories };
}

function configureOptions(binding: Binding | undefined) {
  return (binding?.allReads() ?? []).flatMap((reference) => {
    const identifier = reference.syntax().parent;
    const member = identifier?.parent;
    const call = member?.parent;
    if ((member?.kind !== "JS_STATIC_MEMBER_EXPRESSION" && member?.kind !== "JS_COMPUTED_MEMBER_EXPRESSION") ||
        member.object?.kind !== "JS_IDENTIFIER_EXPRESSION" || memberName(member) !== "configure" ||
        call?.kind !== "JS_CALL_EXPRESSION") return [];
    const option = call.arguments?.args[0];
    return option ? [option] : [];
  });
}

function strictValue(model: SemanticModel, value: AnyJsAstNode | undefined) {
  value = unwrap(value);
  if (stringValue(value) === "error" || inlineFunction(value)) return true;
  const binding = bindingOf(model, value);
  if (!binding) return false;
  const declaration = binding.syntax().parent;
  return (declaration?.kind === "JS_FUNCTION_DECLARATION" || inlineFunction(initialValue(binding))) &&
    assignments(binding).every(inlineFunction);
}

function strict(model: SemanticModel, nodes: (AnyJsAstNode | undefined)[], names: ReadonlySet<string>) {
  const options = new Map<string, boolean>();
  function invalidate() {
    for (const name of options.keys()) options.set(name, false);
  }
  function apply(node: AnyJsAstNode | undefined) {
    node = unwrap(node);
    if (node?.kind !== "JS_OBJECT_EXPRESSION") {
      invalidate();
      return;
    }
    for (const member of node.members) {
      if (member.kind === "JS_SPREAD") {
        apply(member.argument);
        continue;
      }
      const name = member.kind === "JS_SHORTHAND_PROPERTY_OBJECT_MEMBER" ? member.name?.valueToken :
        "name" in member ? keyName(member.name) : undefined;
      if (name === undefined) {
        invalidate();
      } else if (names.has(name)) {
        if (member.kind === "JS_METHOD_OBJECT_MEMBER") options.set(name, true);
        else if (member.kind === "JS_PROPERTY_OBJECT_MEMBER") options.set(name, strictValue(model, member.value));
        else if (member.kind === "JS_SHORTHAND_PROPERTY_OBJECT_MEMBER") options.set(name, strictValue(model, member.name));
        else options.set(name, false);
      }
    }
  }
  for (const node of nodes) apply(node);
  return options.size > 0 && [...options.values()].every(Boolean);
}

export const strictMsw = defineRule({
  query: ast(...roots, { semantic: true }),
  run(root, context) {
    const { model } = context;
    const violations = root.descendants(calls).filter((call) => {
      const callee = unwrap(call.callee);
      if (callee?.kind !== "JS_STATIC_MEMBER_EXPRESSION") return false;
      const method = memberName(callee);
      if (method !== "listen" && method !== "start" && method !== "enable") return false;

      const { binding, factories } = serverFactories(model, callee.object);
      const name = factories[0]?.name;
      if (!name || starters.get(name) !== method || factories.some((item) => item.name !== name)) return false;
      if (name !== "defineNetwork") return !strict(model, [call.arguments?.args[0]], unhandledOptions);

      const configured = configureOptions(binding);
      return factories.some(({ call }) => !strict(model, [call.arguments?.args[0], ...configured], networkOptions));
    });
    reportCount("strictMsw", context, root, violations,
      'Start MSW with { onUnhandledFrame: "error" } (msw 3) or { onUnhandledRequest: "error" } (msw 2). Add a handler for every request the test makes, with passthrough() for local origins the test owns.',
      "lenient MSW starts");
  },
});
