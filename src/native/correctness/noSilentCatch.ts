import { ast, defineRule, nodeKinds, type AnyJsAstNode, type JsCallExpression } from "@biomejs/runtime/plugin";
import { identifier, inlineFunction, memberName, roots, unwrap } from "../helpers/syntax.js";
import { ruleSupport } from "../helpers/rule-support.js";

const rule = ruleSupport("noSilentCatch");
const calls = nodeKinds("JS_CALL_EXPRESSION");
const testName = /\.(?:test|e2e|test-utils|fixture)\.[cm]?[jt]sx?$/u;
const testDirectory = /(?:^|\/)(?:test|tests|__tests__|e2e)\//u;
const chainMethods = new Set(["catch", "then", "finally"]);

function emptyValue(node: AnyJsAstNode | undefined) {
  node = unwrap(node);
  if (identifier(node) === "undefined" || node?.kind === "JS_NULL_LITERAL_EXPRESSION") return true;
  if (node?.kind !== "JS_UNARY_EXPRESSION" || node.operatorToken !== "void") return false;
  const argument = unwrap(node.argument);
  return argument !== undefined && (
    argument.kind.endsWith("_LITERAL_EXPRESSION") || argument.kind === "JS_REGEX_LITERAL_EXPRESSION"
  );
}

function silentHandler(node: AnyJsAstNode | undefined) {
  node = unwrap(node);
  if (!inlineFunction(node)) return false;
  const body = node.body;
  if (body?.kind !== "JS_FUNCTION_BODY") return emptyValue(body);
  const [statement, ...rest] = body.statements;
  return body.directives.length === 0 && (!statement || (rest.length === 0 &&
    statement.kind === "JS_RETURN_STATEMENT" && (!statement.argument || emptyValue(statement.argument))));
}

function discarded(node: JsCallExpression) {
  let current: AnyJsAstNode = node;
  for (;;) {
    const parent: AnyJsAstNode | undefined = current.parent;
    if (parent?.kind === "JS_PARENTHESIZED_EXPRESSION") {
      current = parent;
      continue;
    }
    if (parent?.kind === "JS_STATIC_MEMBER_EXPRESSION" || parent?.kind === "JS_COMPUTED_MEMBER_EXPRESSION") {
      const call: AnyJsAstNode | undefined = parent.parent;
      if (parent.object?.text === current.text && call?.kind === "JS_CALL_EXPRESSION" &&
          chainMethods.has(memberName(call.callee) ?? "")) {
        current = call;
        continue;
      }
    }
    return parent?.kind === "JS_EXPRESSION_STATEMENT" ||
      (parent?.kind === "JS_UNARY_EXPRESSION" && parent.operatorToken === "void");
  }
}

export const noSilentCatch = defineRule({
  query: ast(...roots),
  run(root, context) {
    const filename = rule.projectFile(context.filePath);
    if (testName.test(filename) || testDirectory.test(filename)) return;

    const violations = root.descendants(calls).filter((call) => {
      const method = memberName(unwrap(call.callee));
      const index = method === "catch" ? 0 : method === "then" ? 1 : -1;
      return index >= 0 && silentHandler(call.arguments?.args[index]) && discarded(call);
    });
    rule.reportCount(context.filePath, root, violations,
      "Discarded promise with an empty rejection handler: the failure disappears. Await it, or record the error in the handler (and hand the promise to waitUntil where the runtime offers one).",
      "discarded silent catches");
  },
});
