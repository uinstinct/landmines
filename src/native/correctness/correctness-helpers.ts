import type { AnyJsAstNode } from "@biomejs/runtime/plugin";

export const roots = ["JS_MODULE", "JS_SCRIPT", "TS_DECLARATION_MODULE"] as const;

export function identifier(node: AnyJsAstNode | undefined) {
  return node?.kind === "JS_IDENTIFIER_EXPRESSION" ? node.name?.valueToken : undefined;
}

export function unwrap(node: AnyJsAstNode | undefined) {
  while (node?.kind === "JS_PARENTHESIZED_EXPRESSION") node = node.expression;
  return node;
}

export function inlineFunction(node: AnyJsAstNode | undefined) {
  return node?.kind === "JS_ARROW_FUNCTION_EXPRESSION" || node?.kind === "JS_FUNCTION_EXPRESSION";
}

export function stringValue(node: AnyJsAstNode | undefined) {
  if (node?.kind === "JS_STRING_LITERAL_EXPRESSION") return unquote(node.valueToken);
}

export function unquote(value: string | undefined) {
  if (value === undefined || !/^["']/u.test(value)) return value;
  return cookEscapes(value.slice(1, -1));
}

export function cookEscapes(value: string) {
  return value.replace(/\\(?:u\{([\da-f]+)\}|u([\da-f]{4})|x([\da-f]{2})|(\r\n|[\s\S]))/giu,
    (_, point, unicode, byte, escaped) => {
      if (point || unicode || byte) {
        const code = Number.parseInt(point ?? unicode ?? byte, 16);
        return code <= 0x10ffff ? String.fromCodePoint(code) : "";
      }
      const escapes: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", "0": "\0" };
      return /^(?:\r\n|[\r\n\u2028\u2029])$/u.test(escaped) ? "" : escapes[escaped] ?? escaped;
    });
}

export function memberName(node: AnyJsAstNode | undefined) {
  if (node?.kind === "JS_STATIC_MEMBER_EXPRESSION") return node.member?.text.trim();
  if (node?.kind === "JS_COMPUTED_MEMBER_EXPRESSION") return stringValue(unwrap(node.member));
}

export function keyName(name: AnyJsAstNode | undefined) {
  if (name?.kind === "JS_LITERAL_MEMBER_NAME") return unquote(name.value);
  if (name?.kind !== "JS_COMPUTED_MEMBER_NAME") return;
  const expression = unwrap(name.expression);
  if (expression?.kind === "JS_NUMBER_LITERAL_EXPRESSION") return expression.valueToken;
  return stringValue(expression);
}
