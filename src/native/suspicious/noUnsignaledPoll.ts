import { ast, defineRule, nodeKinds, type AnyJsAstNode, type SemanticRuleContext } from "@biomejs/runtime/plugin";
import { identifier, memberName, roots, unwrap } from "../correctness/correctness-helpers.js";
import { correctnessFilename, reportCount } from "../correctness/correctness-settings-helpers.js";
import { bindingOf, importedFrom, isTestSupportFile, memberObject } from "./suspicious-helpers.js";

const pollSources = new Set(["vitest", "vite-plus/test", "@playwright/test", "playwright/test"]);
const spyMatchers =
  /^(?:toHaveBeenCalled|toHaveBeenCalledOnce|toHaveBeenCalledTimes|toHaveBeenCalledWith|toHaveBeenCalledExactlyOnceWith|toHaveBeenLastCalledWith|toHaveBeenNthCalledWith|toHaveReturned|toHaveReturnedTimes|toHaveReturnedWith|toHaveLastReturnedWith|toHaveNthReturnedWith|toHaveResolved|toHaveResolvedTimes|toHaveResolvedWith|toHaveLastResolvedWith|toHaveNthResolvedWith)$/u;
const candidates = nodeKinds("JS_CALL_EXPRESSION", "JS_WHILE_STATEMENT", "JS_DO_WHILE_STATEMENT", "JS_FOR_STATEMENT");

function apiName(context: SemanticRuleContext, node: AnyJsAstNode | undefined) {
  const imported = importedFrom(context, node);
  if (imported && pollSources.has(imported.module)) return imported.name === "vitest" ? "vi" : imported.name;
  if (!bindingOf(context, node)) return identifier(node);
}

function path(node: AnyJsAstNode | undefined): string[] | undefined {
  node = unwrap(node);
  const name = identifier(node);
  if (name) return [name];
  const receiver = memberObject(node);
  if (!receiver) return;
  const names = receiver.kind === "JS_AWAIT_EXPRESSION" && unwrap(receiver.argument)?.kind === "JS_CALL_EXPRESSION"
    ? ["await"] : path(receiver);
  if (names) return [...names, node?.kind === "JS_STATIC_MEMBER_EXPRESSION" ? memberName(node) ?? "[]" : "[]"];
}

function recorder(node: AnyJsAstNode | undefined) {
  const names = path(node);
  const last = names?.at(-1);
  return names && !names.includes("current") &&
    (names.includes("mock") || (names.length > (names[0] === "await" ? 2 : 1) && (last === "length" || last === "size")));
}

function polledValue(callback: AnyJsAstNode | undefined) {
  callback = unwrap(callback);
  if (callback?.kind !== "JS_ARROW_FUNCTION_EXPRESSION" && callback?.kind !== "JS_FUNCTION_EXPRESSION") return;
  const body = callback.body;
  if (body?.kind !== "JS_FUNCTION_BODY") return unwrap(body);
  const [statement, ...rest] = body.statements;
  if (rest.length) return;
  if (statement?.kind === "JS_RETURN_STATEMENT") return unwrap(statement.argument);
  if (statement?.kind === "JS_EXPRESSION_STATEMENT") return unwrap(statement.expression);
}

function matchesRecorder(matcher: string | undefined, node: AnyJsAstNode | undefined) {
  const names = path(node);
  return names && !names.includes("current") && (matcher === "toHaveLength" || spyMatchers.test(matcher ?? ""));
}

function assertsRecorder(context: SemanticRuleContext, node: AnyJsAstNode) {
  if (node.kind !== "JS_CALL_EXPRESSION") return false;
  const matcher = unwrap(node.callee);
  if (matcher?.kind !== "JS_STATIC_MEMBER_EXPRESSION" && matcher?.kind !== "JS_COMPUTED_MEMBER_EXPRESSION") return false;
  let subject = memberObject(matcher);
  if (subject?.kind === "JS_STATIC_MEMBER_EXPRESSION" && memberName(subject) === "not") subject = memberObject(subject);
  if (subject?.kind !== "JS_CALL_EXPRESSION" || apiName(context, unwrap(subject.callee)) !== "expect") return false;
  const target = subject.arguments?.args[0];
  return recorder(target) || matchesRecorder(matcher.kind === "JS_STATIC_MEMBER_EXPRESSION" ? memberName(matcher) : undefined, target);
}

function conditionReadsRecorder(node: AnyJsAstNode | undefined): boolean {
  node = unwrap(node);
  if (recorder(node)) return true;
  switch (node?.kind) {
    case "JS_BINARY_EXPRESSION":
    case "JS_LOGICAL_EXPRESSION":
    case "JS_SEQUENCE_EXPRESSION":
      return conditionReadsRecorder(node.left) || conditionReadsRecorder(node.right);
    case "JS_UNARY_EXPRESSION":
      return conditionReadsRecorder(node.argument);
    default: return false;
  }
}

function within(node: AnyJsAstNode | undefined, predicate: (node: AnyJsAstNode) => boolean): boolean {
  if (!node || node.kind === "JS_ARROW_FUNCTION_EXPRESSION" || node.kind === "JS_FUNCTION_EXPRESSION" ||
      node.kind === "JS_FUNCTION_DECLARATION") return false;
  return predicate(node) || node.children().some((child) => within(child, predicate));
}

function readsClock(node: AnyJsAstNode) {
  if (node.kind === "JS_NEW_EXPRESSION") return identifier(unwrap(node.callee)) === "Date" && !node.arguments?.args.length;
  if (node.kind !== "JS_CALL_EXPRESSION") return false;
  const callee = unwrap(node.callee);
  return /^now(?:[A-Z_]|$)/u.test(identifier(callee) ?? "") ||
    (callee?.kind === "JS_STATIC_MEMBER_EXPRESSION" && memberName(callee) === "now");
}

export const noUnsignaledPoll = defineRule({
  query: ast(...roots, { semantic: true }),
  run(root, context) {
    const support = isTestSupportFile(correctnessFilename(context));
    const violations: AnyJsAstNode[] = [];
    root.walk(candidates, (node) => {
      if (node.kind !== "JS_CALL_EXPRESSION") {
        if (support && within(node.body, (child) => child.kind === "JS_AWAIT_EXPRESSION") &&
            (within(node.test, readsClock) || within(node.body, (child) =>
              (child.kind === "JS_IF_STATEMENT" || child.kind === "JS_CONDITIONAL_EXPRESSION") &&
              within(child.test, readsClock)))) violations.push(node);
        return;
      }
      const callee = unwrap(node.callee);
      const method = callee?.kind === "JS_STATIC_MEMBER_EXPRESSION" ? memberName(callee) : undefined;
      const object = memberObject(callee);
      const api = apiName(context, object);
      const poll = method === "poll" && api === "expect";
      const waitUntil = method === "waitUntil" && api === "vi";
      const imported = importedFrom(context, object ?? callee);
      const library = imported?.module.startsWith("@testing-library/") &&
        (object ? imported.name === "*" && method === "waitFor" : imported.name === "waitFor");
      if (!poll && !waitUntil && !(method === "waitFor" && api === "vi") && !library) return;
      const value = polledValue(node.arguments?.args[0]);
      if (!value) return;
      let matcher = node.parent;
      if (matcher?.kind === "JS_STATIC_MEMBER_EXPRESSION" && memberName(matcher) === "not") matcher = matcher.parent;
      if (recorder(value) || (poll ? matchesRecorder(memberName(matcher), value) :
          waitUntil ? conditionReadsRecorder(value) : assertsRecorder(context, value))) violations.push(node);
    });
    reportCount("noUnsignaledPoll", context, root, violations, (node) => node.kind === "JS_CALL_EXPRESSION"
      ? "Await a signal instead of polling a request recorder or spy: resolve a Promise.withResolvers() deferred from the handler or callback that records it, then await its promise, or await the operation's own completion. A deadline-bound poll on a counter fails under CPU load, and a longer timeout only hides that."
      : "Await a signal instead of looping until a clock deadline: resolve a Promise.withResolvers() deferred where the awaited state changes, subscribe to the event that announces it, or await the operation's own completion. A loop that retries until a deadline passes guesses how long real work takes and fails under CPU load.",
    "unsignaled polls");
  },
});
