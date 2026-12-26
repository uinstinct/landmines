import { ast, defineRule, nodeKinds, type AnyJsAstNode } from "@biomejs/runtime/plugin";
import { cookEscapes, memberName, roots, stringValue, unwrap } from "../helpers/syntax.js";
import { ruleSupport } from "../helpers/rule-support.js";

const rule = ruleSupport("noStylingClassAssertion");
const stylingToken =
  /(?<![\w-])(?:(?:text|bg|border|fill|stroke)-[\w-]*foreground|bg-disabled|bg-component|bg-transparent|bg-\(--|opacity-|invisible|hidden|sr-only)|dark:/u;
const calls = nodeKinds("JS_CALL_EXPRESSION");

function argumentText(node: AnyJsAstNode) {
  node = unwrap(node) ?? node;
  if (node.kind === "JS_REGEX_LITERAL_EXPRESSION") {
    return node.valueToken?.replace(/^\/|\/[a-z]*$/gu, "") ?? "";
  }
  if (node.kind === "JS_TEMPLATE_EXPRESSION" && !node.tag) {
    return node.elements.flatMap((element) => element.kind === "JS_TEMPLATE_CHUNK_ELEMENT"
      ? [cookEscapes(element.templateChunkToken ?? "")] : []).join(" ");
  }
  return stringValue(node) ?? "";
}

export const noStylingClassAssertion = defineRule({
  query: ast(...roots),
  run(root, context) {
    if (!/\.browser\.test\.tsx?$/u.test(context.filePath)) return;
    const violations: AnyJsAstNode[] = [];
    root.walk(calls, (node) => {
      const callee = unwrap(node.callee);
      if (callee?.kind === "JS_STATIC_MEMBER_EXPRESSION" && memberName(callee) === "toHaveClass" &&
          node.arguments?.args.some((argument) => stylingToken.test(argumentText(argument)))) {
        violations.push(node);
      }
    });
    rule.reportCount(context.filePath, root, violations,
      "Do not assert a styling class in a browser test. Assert the state it encodes: toBeDisabled(), aria-disabled, toBeVisible(), the role and accessible name, or a data-state attribute.",
      "styling class assertions");
  },
});
