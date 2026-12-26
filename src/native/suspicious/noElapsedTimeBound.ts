import { ast, defineRule, nodeKinds, type AnyJsAstNode, type SemanticRuleContext } from "@biomejs/runtime/plugin";
import { identifier, keyName, memberName, roots, stringValue, unwrap } from "../correctness/correctness-helpers.js";
import { report } from "../correctness/correctness-settings-helpers.js";
import { enclosingCallback, memberObject, reference, sameSyntax } from "./suspicious-helpers.js";

const calls = nodeKinds("JS_CALL_EXPRESSION");
const tests = ["test", "it"];

function clock(node: AnyJsAstNode | undefined) {
  node = unwrap(node);
  const callee = node?.kind === "JS_CALL_EXPRESSION" ? unwrap(node.callee) : undefined;
  return callee?.kind === "JS_STATIC_MEMBER_EXPRESSION" && memberName(callee) === "now" &&
    ["Date", "performance"].includes(identifier(memberObject(callee)) ?? "");
}

function declaration(context: SemanticRuleContext, node: AnyJsAstNode | undefined, owner: AnyJsAstNode) {
  const name = reference(node);
  const declarator = name && context.model.binding(name)?.syntax().parent;
  if (declarator?.kind === "JS_VARIABLE_DECLARATOR" && sameSyntax(enclosingCallback(declarator, tests), owner)) {
    return declarator;
  }
}

function direction(context: SemanticRuleContext, value: AnyJsAstNode | undefined, owner: AnyJsAstNode | undefined) {
  const node = unwrap(value);
  if (node?.kind !== "JS_BINARY_EXPRESSION" || node.operatorToken !== "-") return;
  if (clock(node.left)) return "forward";
  if (clock(node.right)) return "reversed";
  if (!owner) return;
  const left = declaration(context, node.left, owner);
  const right = declaration(context, node.right, owner);
  if (left && right && clock(left.initializer?.expression) && clock(right.initializer?.expression)) {
    return owner.text.indexOf(left.text) > owner.text.indexOf(right.text) ? "forward" : "reversed";
  }
}

function fakesClock(node: AnyJsAstNode | undefined) {
  node = unwrap(node);
  if (node?.kind !== "JS_OBJECT_EXPRESSION") return true;
  const option = node.members.find((member) => member.kind === "JS_PROPERTY_OBJECT_MEMBER" &&
    member.name?.kind === "JS_LITERAL_MEMBER_NAME" && keyName(member.name) === "toFake");
  const value = option?.kind === "JS_PROPERTY_OBJECT_MEMBER" ? unwrap(option.value) : undefined;
  return value?.kind !== "JS_ARRAY_EXPRESSION" || value.elements.some((element) => {
    const name = stringValue(element);
    return name === undefined || name === "Date" || name === "performance";
  });
}

export const noElapsedTimeBound = defineRule({
  query: ast(...roots, { semantic: true }),
  run(root, context) {
    if (!/\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(context.filePath)) return;
    const violations: { node: AnyJsAstNode; order: number }[] = [];
    const fake: { owner?: AnyJsAstNode; order: number }[] = [];
    const real: { owner: AnyJsAstNode; order: number }[] = [];
    let next = 0;
    root.walk(calls, (node) => {
      const order = next++;
      const callee = unwrap(node.callee);
      if (callee?.kind !== "JS_STATIC_MEMBER_EXPRESSION") return;
      const method = memberName(callee) ?? "";
      const owner = enclosingCallback(node, tests);
      let subject = memberObject(callee);
      if (["vi", "jest"].includes(identifier(subject) ?? "")) {
        if (method === "useFakeTimers" && fakesClock(node.arguments?.args[0])) {
          fake.push({ owner: enclosingCallback(node, [...tests, "describe"]), order });
        } else if (method === "useRealTimers" && owner) {
          real.push({ owner, order });
        }
      }
      const negated = subject?.kind === "JS_STATIC_MEMBER_EXPRESSION" && memberName(subject) === "not";
      if (negated) subject = memberObject(subject);
      if (subject?.kind !== "JS_CALL_EXPRESSION" || identifier(unwrap(subject.callee)) !== "expect") return;
      const value = subject.arguments?.args[0];
      const elapsed = direction(context, value, owner) ??
        (owner && direction(context, declaration(context, value, owner)?.initializer?.expression, owner));
      if (!elapsed) return;
      const flipped = negated !== (elapsed === "reversed");
      if ((flipped ? ["toBeGreaterThan", "toBeGreaterThanOrEqual"] : ["toBeLessThan", "toBeLessThanOrEqual"]).includes(method)) {
        violations.push({ node, order });
      }
    });
    for (const { node, order } of violations) {
      const ancestors = node.ancestors();
      const fakes = fake.filter(({ owner }) => !owner || ancestors.some((ancestor) => sameSyntax(ancestor, owner)));
      const restored = real.some(({ owner, order: reset }) => reset < order &&
        ancestors.some((ancestor) => sameSyntax(ancestor, owner)) && fakes.every(({ order }) => order < reset));
      if (!fakes.length || restored) {
        report("noElapsedTimeBound", context, node,
          "An upper bound on elapsed wall-clock time measures how busy the CI host was, not whether the deadline fired. Assert the ordering that proves the deadline (the abort signal fired before the held response, the lock predicate resolved while the lock was held) instead of how long the whole call took.");
      }
    }
  },
});
