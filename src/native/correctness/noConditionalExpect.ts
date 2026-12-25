import { ast, defineRule, nodeKinds, type AnyJsAstNode } from "@biomejs/runtime/plugin";
import { identifier, inlineFunction, memberName, roots, unwrap } from "./correctness-helpers.js";
import { reportCount } from "./correctness-settings-helpers.js";

const control = nodeKinds(
  "JS_CALL_EXPRESSION", "JS_IF_STATEMENT", "JS_CONDITIONAL_EXPRESSION", "JS_SWITCH_STATEMENT",
  "JS_LOGICAL_EXPRESSION", "JS_CATCH_CLAUSE", "JS_BLOCK_STATEMENT", "JS_FUNCTION_BODY",
);

function callRoot(node: AnyJsAstNode | undefined): string | undefined {
  node = unwrap(node);
  switch (node?.kind) {
    case "JS_CALL_EXPRESSION": return callRoot(node.callee);
    case "JS_TEMPLATE_EXPRESSION": return callRoot(node.tag);
    case "JS_STATIC_MEMBER_EXPRESSION":
    case "JS_COMPUTED_MEMBER_EXPRESSION": return callRoot(node.object);
    default: return identifier(node);
  }
}

function returns(node: AnyJsAstNode | undefined) {
  return node?.kind === "JS_RETURN_STATEMENT" || (node?.kind === "JS_BLOCK_STATEMENT" &&
    node.statements.some(({ kind }) => kind === "JS_RETURN_STATEMENT"));
}

export const noConditionalExpect = defineRule({
  query: ast(...roots),
  run(root, context) {
    const violations: AnyJsAstNode[] = [];

    // Undefined means outside a test, false means an unguarded part of a test.
    function scan(node: AnyJsAstNode | undefined, conditional: boolean | undefined) {
      if (!node) return;
      const guarded = conditional === undefined ? undefined : true;
      switch (node.kind) {
        case "JS_CALL_EXPRESSION": {
          const callee = unwrap(node.callee);
          const method = callee?.kind === "JS_STATIC_MEMBER_EXPRESSION" ? memberName(callee) : undefined;
          if (conditional && (identifier(callee) === "expect" ||
              (callee?.kind === "JS_STATIC_MEMBER_EXPRESSION" && identifier(callee.object) === "expect" &&
                ["element", "poll", "soft"].includes(method ?? "")))) {
            violations.push(node);
          }
          scan(callee, conditional);
          const testCall = ["test", "it"].includes(callRoot(callee) ?? "");
          for (const [index, argument] of (node.arguments?.args ?? []).entries()) {
            const rejection = (method === "catch" && index === 0) || (method === "then" && index === 1);
            scan(argument, inlineFunction(unwrap(argument)) && testCall ? false :
              inlineFunction(unwrap(argument)) && rejection ? guarded : conditional);
          }
          return;
        }
        case "JS_IF_STATEMENT":
          scan(node.test, conditional);
          scan(node.consequent, guarded);
          scan(node.elseClause?.alternate, guarded);
          return;
        case "JS_CONDITIONAL_EXPRESSION":
          scan(node.test, conditional);
          scan(node.consequent, guarded);
          scan(node.alternate, guarded);
          return;
        case "JS_SWITCH_STATEMENT":
          scan(node.discriminant, conditional);
          for (const clause of node.cases) scan(clause, guarded);
          return;
        case "JS_LOGICAL_EXPRESSION":
          scan(node.left, conditional);
          scan(node.right, guarded);
          return;
        case "JS_CATCH_CLAUSE":
          for (const child of node.children()) scan(child, guarded);
          return;
        case "JS_BLOCK_STATEMENT":
        case "JS_FUNCTION_BODY":
          for (const statement of node.statements) {
            scan(statement, conditional);
            if (statement.kind === "JS_IF_STATEMENT" &&
                (returns(statement.consequent) || returns(statement.elseClause?.alternate))) {
              conditional = guarded;
            }
          }
          return;
        default:
          node.walk(control, (child) => {
            scan(child, conditional);
            return false;
          });
      }
    }

    scan(root, undefined);
    reportCount("noConditionalExpect", context, root, violations,
      "An expect inside a branch of a fake passes silently when the branch never runs; record what the fake received and assert in the test body with expect.assertions(n).",
      "conditional expects");
  },
});
