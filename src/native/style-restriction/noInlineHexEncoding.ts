import { ast, defineRule, nodeKinds, type AnyJsAstNode, type JsCallExpression } from "@biomejs/runtime/plugin";
import { roots, unwrap } from "../helpers/syntax.js";
import { ruleSupport } from "../helpers/rule-support.js";

const rule = ruleSupport("noInlineHexEncoding", "warn");
const calls = nodeKinds("JS_CALL_EXPRESSION");
const loops = nodeKinds("JS_DO_WHILE_STATEMENT", "JS_FOR_IN_STATEMENT", "JS_FOR_OF_STATEMENT",
  "JS_FOR_STATEMENT", "JS_WHILE_STATEMENT");

function member(node: AnyJsAstNode | undefined) {
  const expression = unwrap(node);
  if (expression?.kind === "JS_STATIC_MEMBER_EXPRESSION") return expression;
  if (expression?.kind === "JS_COMPUTED_MEMBER_EXPRESSION" &&
      expression.member?.kind === "JS_IDENTIFIER_EXPRESSION") return expression;
}

function isNumber(node: AnyJsAstNode | undefined, value: number) {
  const expression = unwrap(node);
  return expression?.kind === "JS_NUMBER_LITERAL_EXPRESSION" &&
    Number(expression.valueToken?.replaceAll("_", "")) === value;
}

function isHexByte(call: JsCallExpression) {
  const pad = member(call.callee);
  const [width, fill] = call.arguments?.args ?? [];
  const fillLiteral = unwrap(fill);
  if (pad?.member?.text !== "padStart" || !isNumber(width, 2) ||
      fillLiteral?.kind !== "JS_STRING_LITERAL_EXPRESSION" ||
      !/^(['"])(?:0|\\x30|\\u0030|\\u\{0*30\})\1$/u.test(fillLiteral.text)) return false;

  const radix = unwrap(pad.object);
  return radix?.kind === "JS_CALL_EXPRESSION" && member(radix.callee)?.member?.text === "toString" &&
    isNumber(radix.arguments?.args[0], 16);
}

function isByteMapper(node: AnyJsAstNode) {
  let child = node;
  for (const parent of node.ancestors()) {
    if (loops.has(parent) && parent.body?.kind === child.kind && parent.body.text === child.text) return true;
    if (parent.kind === "JS_ARROW_FUNCTION_EXPRESSION" || parent.kind === "JS_FUNCTION_EXPRESSION") {
      let argument = parent.parent;
      while (argument?.kind === "JS_PARENTHESIZED_EXPRESSION") argument = argument.parent;
      const call = argument?.kind === "JS_CALL_ARGUMENT_LIST" ? argument.parent?.parent : undefined;
      if (call?.kind !== "JS_CALL_EXPRESSION") return false;
      const method = member(call.callee);
      const name = method?.member?.text;
      return name === "map" || name === "reduce" ||
        (name === "from" && method?.object?.kind === "JS_IDENTIFIER_EXPRESSION" && method.object.text === "Array");
    }
    child = parent;
  }
  return false;
}

export const noInlineHexEncoding = defineRule({
  query: ast(...roots),
  run(root, { filePath }) {
    const violations = root.descendants(calls).filter((call) => isHexByte(call) && isByteMapper(call));
    rule.reportCount(filePath, root, violations,
      "Inline byte hex encoding: use Uint8Array.prototype.toHex() or one shared helper instead of a per-byte toString(16).padStart(2, '0') loop.",
      "inline hex encodings");
  },
});
