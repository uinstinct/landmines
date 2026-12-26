import { ast, defineRule, nodeKinds, type AnyJsAstNode } from "@biomejs/runtime/plugin";
import { callbackCall, callRoot, identifier, roots, staticMethod, unwrap } from "../helpers/syntax.js";
import { isTestSupportPath } from "../../test-support.js";
import { ruleSupport } from "../helpers/rule-support.js";

const rule = ruleSupport("noSharedSignal");
const candidates = nodeKinds("JS_CALL_EXPRESSION", "JS_NEW_EXPRESSION");

function sharedAcrossTests(node: AnyJsAstNode) {
  let stored = false;
  for (const ancestor of node.ancestors()) {
    switch (ancestor.kind) {
      case "JS_VARIABLE_DECLARATOR":
      case "JS_ASSIGNMENT_EXPRESSION":
      case "JS_PROPERTY_CLASS_MEMBER":
        stored = true;
        break;
      case "JS_AWAIT_EXPRESSION":
        if (!stored) return false;
        break;
      case "JS_FUNCTION_DECLARATION":
        return false;
      case "JS_ARROW_FUNCTION_EXPRESSION":
      case "JS_FUNCTION_EXPRESSION":
        if (!["describe", "suite"].includes(callRoot(callbackCall(ancestor)?.callee) ?? "")) return false;
        break;
    }
  }
  return stored;
}

export const noSharedSignal = defineRule({
  query: ast(...roots),
  run(root, context) {
    if (!isTestSupportPath(rule.projectFile(context.filePath).split("/"))) return;
    const violations: AnyJsAstNode[] = [];
    let hasTests = false;
    root.walk(candidates, (node) => {
      if (node.kind === "JS_CALL_EXPRESSION") {
        if (["test", "it"].includes(callRoot(node.callee) ?? "")) hasTests = true;
        if (staticMethod(node.callee, "AbortSignal", "timeout") && sharedAcrossTests(node)) violations.push(node);
      } else if (identifier(unwrap(node.callee)) === "AbortController") {
        const initializer = node.parent;
        const declarator = initializer?.parent;
        const declaration = declarator?.parent?.parent;
        if (initializer?.kind === "JS_INITIALIZER_CLAUSE" && declarator?.kind === "JS_VARIABLE_DECLARATOR" &&
            declaration?.kind === "JS_VARIABLE_DECLARATION" && declaration.kindToken === "const" && sharedAcrossTests(node)) {
          violations.push(node);
        }
      }
    });
    rule.reportCount(context.filePath, root, violations.filter((node) => hasTests || node.kind !== "JS_NEW_EXPRESSION"),
      (node) => node.kind === "JS_NEW_EXPRESSION"
        ? "This AbortController is shared by every test in the file: once one test aborts it, every later test sees an aborted signal. Create the controller inside the test or in beforeEach."
        : "This AbortSignal.timeout starts counting when the module loads, so fixtures and earlier tests spend its budget and a later request aborts. Create the signal where the request is made, for example with a function that returns fresh request options per call.",
      "shared signals");
  },
});
