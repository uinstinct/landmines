import { ast, defineRule, nodeKinds, type AnyJsAstNode, type JsCallExpression, type RuleContext } from "@biomejs/runtime/plugin";
import { identifier, memberName, roots, unwrap } from "../helpers/syntax.js";
import { ruleSupport } from "../helpers/rule-support.js";

const rule = ruleSupport("noStaleRenderAssertion");
const browserTest = /\.browser\.test\.[cm]?[jt]sx?$/u;
const renders = /(?:\brenderHook\s*\(|\.rerender\s*\(|\bact\s*\(|\bexpect\s*\.\s*element\s*\()/u;
const blocks = nodeKinds("JS_BLOCK_STATEMENT", "JS_FUNCTION_BODY");
const callsAndBlocks = nodeKinds("JS_CALL_EXPRESSION", "JS_BLOCK_STATEMENT", "JS_FUNCTION_BODY");

function renderedHook(node: AnyJsAstNode | undefined) {
  let current = unwrap(node);
  while (current?.kind === "JS_STATIC_MEMBER_EXPRESSION" || current?.kind === "JS_COMPUTED_MEMBER_EXPRESSION") {
    const object = unwrap(current.object);
    if (current.kind === "JS_STATIC_MEMBER_EXPRESSION" && memberName(current) === "current" &&
        object?.kind === "JS_STATIC_MEMBER_EXPRESSION" && memberName(object) === "result") {
      return identifier(unwrap(object.object));
    }
    current = object;
  }
}

function awaited(node: AnyJsAstNode) {
  for (const parent of node.ancestors()) {
    if (parent.kind === "JS_AWAIT_EXPRESSION") return true;
    if (!["JS_STATIC_MEMBER_EXPRESSION", "JS_COMPUTED_MEMBER_EXPRESSION", "JS_CALL_EXPRESSION",
      "JS_CALL_ARGUMENTS", "JS_CALL_ARGUMENT_LIST", "JS_PARENTHESIZED_EXPRESSION"].includes(parent.kind)) {
      return false;
    }
  }
  return false;
}

function awaitedExpression(statement: AnyJsAstNode) {
  if (statement.kind === "JS_EXPRESSION_STATEMENT") {
    const expression = unwrap(statement.expression);
    if (expression?.kind === "JS_AWAIT_EXPRESSION") return expression.argument;
  }
  if (statement.kind === "JS_VARIABLE_STATEMENT") {
    for (const declaration of statement.declaration?.declarators ?? []) {
      const expression = unwrap(declaration.kind === "JS_VARIABLE_DECLARATOR" ? declaration.initializer?.expression : undefined);
      if (expression?.kind === "JS_AWAIT_EXPRESSION") return expression.argument;
    }
  }
}

function polledCallback(expression: AnyJsAstNode) {
  let current = unwrap(expression);
  while (current?.kind === "JS_CALL_EXPRESSION") {
    const callee = unwrap(current.callee);
    if (callee?.kind !== "JS_STATIC_MEMBER_EXPRESSION" && callee?.kind !== "JS_COMPUTED_MEMBER_EXPRESSION") return;
    const object = unwrap(callee.object);
    const receiver = identifier(object);
    if (receiver) {
      const method = callee.kind === "JS_STATIC_MEMBER_EXPRESSION" ? memberName(callee) : undefined;
      if ((receiver === "expect" && method === "poll") ||
          (receiver === "vi" && (method === "waitFor" || method === "waitUntil"))) {
        return current.arguments?.args[0];
      }
      return;
    }
    current = object;
  }
}

function checkAssertion(call: JsCallExpression, polled: string, context: RuleContext) {
  const hook = identifier(unwrap(call.callee)) === "expect" && renderedHook(call.arguments?.args[0]);
  if (!hook || awaited(call)) return;
  const reads = new RegExp(`\\b${hook.replaceAll(/[^\p{ID_Continue}]/gu, "\\$&")}\\s*\\.\\s*result\\b`, "u");
  if (reads.test(polled)) return;
  rule.report(call,
    `${hook}.result.current is the last React render, and the awaited poll before it watched ${polled.replaceAll(/\s+/gu, " ")}, which updates a macrotask before the component re-renders (query cache, store, recorder). The sample that satisfied the poll can land inside that window, so this synchronous read sees the previous render. Poll the rendered value instead: await expect.poll(() => ${hook}.result.current).toStrictEqual(expected).`);
}

export const noStaleRenderAssertion = defineRule({
  query: ast(...roots),
  run(root, context) {
    const { filePath } = context;
    if (!browserTest.test(filePath)) return;
    function scanStatements(statements: readonly AnyJsAstNode[]) {
      let polled: string | undefined;
      for (const statement of statements) {
        if (polled !== undefined && statement.kind !== "JS_BLOCK_STATEMENT") {
          const previous = polled;
          statement.walk(callsAndBlocks, (node) => {
            if (node.kind !== "JS_CALL_EXPRESSION") return false;
            checkAssertion(node, previous, context);
          });
        }
        const expression = awaitedExpression(statement);
        if (!expression) continue;
        const callback = polledCallback(expression);
        if (callback) polled = callback.text.trim();
        else if (renders.test(expression.text)) polled = undefined;
      }
    }

    scanStatements(root.kind === "JS_SCRIPT" ? root.statements : root.items);
    for (const block of root.descendants(blocks)) scanStatements(block.statements);
  },
});
