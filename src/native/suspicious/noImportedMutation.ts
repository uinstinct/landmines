import { ast, defineRule, nodeKinds, type AnyJsAstNode } from "@biomejs/runtime/plugin";
import { identifier, memberName, roots, unwrap } from "../correctness/correctness-helpers.js";
import { reportCount } from "../correctness/correctness-settings-helpers.js";
import { memberObject, reference } from "./suspicious-helpers.js";

const mutators: Record<string, readonly string[]> = {
  Object: ["assign", "defineProperty", "defineProperties"],
  Reflect: ["set", "defineProperty", "deleteProperty"],
};
const candidates = nodeKinds(
  "JS_ASSIGNMENT_EXPRESSION", "JS_CALL_EXPRESSION", "JS_UNARY_EXPRESSION",
  "JS_PRE_UPDATE_EXPRESSION", "JS_POST_UPDATE_EXPRESSION",
);

function assignedObject(node: AnyJsAstNode | undefined) {
  while (node?.kind === "JS_PARENTHESIZED_ASSIGNMENT") node = node.assignment;
  if (node?.kind === "JS_STATIC_MEMBER_ASSIGNMENT" || node?.kind === "JS_COMPUTED_MEMBER_ASSIGNMENT") {
    return unwrap(node.object);
  }
  return memberObject(unwrap(node));
}

export const noImportedMutation = defineRule({
  query: ast(...roots, { semantic: true }),
  run(root, context) {
    if (!/\.(?:test|spec|fixture|test-utils)\.[cm]?[jt]sx?$/u.test(context.filePath)) return;
    const violations: AnyJsAstNode[] = [];
    root.walk(candidates, (node) => {
      let object: AnyJsAstNode | undefined;
      switch (node.kind) {
        case "JS_ASSIGNMENT_EXPRESSION":
          object = assignedObject(node.left);
          break;
        case "JS_PRE_UPDATE_EXPRESSION":
        case "JS_POST_UPDATE_EXPRESSION":
          object = assignedObject(node.operand);
          break;
        case "JS_UNARY_EXPRESSION":
          if (node.operatorToken === "delete") object = assignedObject(node.argument);
          break;
        case "JS_CALL_EXPRESSION": {
          const callee = unwrap(node.callee);
          if (callee?.kind === "JS_STATIC_MEMBER_EXPRESSION" &&
              mutators[identifier(unwrap(callee.object)) ?? ""]?.includes(memberName(callee) ?? "")) {
            object = unwrap(node.arguments?.args[0]);
          }
        }
      }
      while (object?.kind === "JS_STATIC_MEMBER_EXPRESSION" || object?.kind === "JS_COMPUTED_MEMBER_EXPRESSION") {
        object = memberObject(object);
      }
      const name = reference(object);
      if (name && context.model.binding(name)?.isImported()) violations.push(node);
    });
    reportCount("noImportedMutation", context, root, violations,
      "Assigning to, defining or deleting a property of an imported binding (including through Object.assign and Reflect) mutates shared module state that every other test in the isolate reads, and a failed restore leaks it. Inject the value through the function's options, the Worker's test binding or a declared test seam, and make the module value readonly.",
      "imported-binding mutations");
  },
});
