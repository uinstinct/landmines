import { ast, defineRule, nodeKinds, type AnyJsAstNode, type SemanticRuleContext } from "@biomejs/runtime/plugin";
import { identifier, memberName, roots, unwrap } from "../correctness/correctness-helpers.js";
import { reportCount } from "../correctness/correctness-settings-helpers.js";
import { callbackCall, callRoot, chain, enclosingCallback, parameters } from "./suspicious-helpers.js";

const branches = nodeKinds("JS_CONDITIONAL_EXPRESSION", "JS_IF_STATEMENT", "JS_SWITCH_STATEMENT");
const references = nodeKinds("JS_REFERENCE_IDENTIFIER");

function expectRoot(node: AnyJsAstNode) {
  if (node.kind !== "JS_CALL_EXPRESSION") return false;
  const callee = unwrap(node.callee);
  return identifier(callee) === "expect" ||
    (callee?.kind === "JS_STATIC_MEMBER_EXPRESSION" && identifier(unwrap(callee.object)) === "expect" &&
      ["element", "poll", "soft"].includes(memberName(callee) ?? ""));
}

function assertionArgument(node: AnyJsAstNode) {
  for (const ancestor of node.ancestors()) {
    if (ancestor.kind !== "JS_CALL_ARGUMENT_LIST") continue;
    const call = ancestor.parent?.parent;
    if (call?.kind === "JS_CALL_EXPRESSION" && chain(call.callee).some(expectRoot)) return true;
  }
  return false;
}

function caseReference(context: SemanticRuleContext, node: Parameters<SemanticRuleContext["model"]["binding"]>[0]) {
  const binding = context.model.binding(node)?.syntax();
  if (!binding) return false;
  for (const owner of binding.ancestors()) {
    if (owner.kind !== "JS_ARROW_FUNCTION_EXPRESSION" && owner.kind !== "JS_FUNCTION_EXPRESSION") continue;
    const call = callbackCall(owner);
    if (!call || !["test", "it", "describe"].includes(callRoot(call.callee) ?? "")) return false;
    const method = chain(call.callee).find((link) =>
      link.kind === "JS_STATIC_MEMBER_EXPRESSION" && ["each", "for"].includes(memberName(link) ?? ""));
    const parameter = binding.ancestors().find(({ parent }) => parent?.kind === "JS_PARAMETER_LIST") ?? binding;
    return memberName(method) === "each"
      ? parameters(owner).some((item) => item.kind === parameter.kind && item.text === parameter.text)
      : memberName(method) === "for" && parameters(owner)[0]?.text === parameter.text;
  }
  return false;
}

export const noParameterBranch = defineRule({
  query: ast(...roots, { semantic: true }),
  run(root, context) {
    const violations: AnyJsAstNode[] = [];
    root.walk(branches, (node) => {
      if (!enclosingCallback(node, ["test", "it"]) || !assertionArgument(node)) return;
      const condition = node.kind === "JS_SWITCH_STATEMENT" ? node.discriminant : node.test;
      let readsParameter = false;
      condition?.walk(references, (reference) => {
        readsParameter ||= caseReference(context, reference);
      });
      if (condition?.kind === "JS_IDENTIFIER_EXPRESSION" && condition.name) {
        readsParameter ||= caseReference(context, condition.name);
      }
      if (readsParameter) violations.push(node);
    });
    reportCount("noParameterBranch", context, root, violations,
      "The expected value for a case belongs in the case table, not in a branch on the parameter; split the test or give the table an explicit expectation column.",
      "parameter branches");
  },
});
