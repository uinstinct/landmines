import { ast, defineRule, nodeKinds, type AnyJsAstNode, type SemanticRuleContext } from "@biomejs/runtime/plugin";
import { identifier, keyName, memberName, roots, unwrap } from "../correctness/correctness-helpers.js";
import { report, reportCount } from "../correctness/correctness-settings-helpers.js";
import {
  bindingOf, callbackCall, chain, functionLike, importedFrom, memberObject, parameters,
  resolveConst, unwrapValue, variableDeclaration,
} from "./suspicious-helpers.js";

const testFunctions = new Set(["test", "it", "describe", "suite"]);
const testModules = new Set(["vitest", "@jest/globals", "@playwright/test", "bun:test"]);
const configTimeouts = new Set(["testTimeout", "hookTimeout"]);
const testTimeouts = new Set(["timeout"]);
const playwrightTimeouts = new Set(["timeout", "globalTimeout"]);
const ignoredMethods = new Set(["each", "for", "extend", "scoped", "override", "configure"]);
const candidates = nodeKinds("JS_CALL_EXPRESSION", "JS_PROPERTY_OBJECT_MEMBER");
const retryMessage = "Do not retry tests. A test that passes on rerun is a flake: wait on the event it depends on and file the failure under the flaky-test tracker.";

function propertyKey(node: AnyJsAstNode) {
  if (node.kind === "JS_SHORTHAND_PROPERTY_OBJECT_MEMBER") return node.name?.valueToken;
  if (node.kind === "JS_PROPERTY_OBJECT_MEMBER" && node.name?.kind === "JS_LITERAL_MEMBER_NAME") {
    return keyName(node.name);
  }
}

function testApi(context: SemanticRuleContext, node: AnyJsAstNode | undefined, depth = 0): string | undefined {
  const links = chain(node);
  const root = links.at(-1);
  if (depth >= 5 || !identifier(root)) return;
  const imported = importedFrom(context, root);
  if (imported) {
    if (!testModules.has(imported.module) && imported.name !== "test") return;
    return imported.name === "*" ? memberName(links.at(-2)) : imported.name;
  }
  const binding = bindingOf(context, root);
  if (!binding) return identifier(root);
  const declared = variableDeclaration(context, root);
  if (declared?.kind === "JS_VARIABLE_DECLARATOR") {
    if (declared.id?.kind === "JS_OBJECT_BINDING_PATTERN") return identifier(root);
    return testApi(context, unwrapValue(declared.initializer?.expression), depth + 1);
  }
}

function testInfo(context: SemanticRuleContext, node: AnyJsAstNode | undefined) {
  const binding = bindingOf(context, node)?.syntax();
  if (binding?.parent?.kind !== "JS_FORMAL_PARAMETER") return false;
  const callback = binding.parent.parent?.parent?.parent;
  if (!callback || parameters(callback)[1]?.text !== binding.parent.text) return false;
  const callee = unwrap(callbackCall(callback)?.callee);
  if (callee?.kind === "JS_STATIC_MEMBER_EXPRESSION") {
    return !["each", "for", "extend"].includes(memberName(callee) ?? "") &&
      testFunctions.has(testApi(context, memberObject(callee)) ?? "");
  }
  return !!identifier(callee) && testFunctions.has(testApi(context, callee) ?? "");
}

function zero(input: AnyJsAstNode | undefined) {
  const node = unwrap(input);
  return node?.kind === "JS_NUMBER_LITERAL_EXPRESSION" && Number(node.valueToken) === 0;
}

export const noFlakeMasking = defineRule({
  query: ast(...roots, { semantic: true }),
  run(root, context) {
    const timeouts: AnyJsAstNode[] = [];
    const inspections = new Set<string>();

    function inspect(input: AnyJsAstNode | undefined, keys: ReadonlySet<string>) {
      const node = resolveConst(context, input);
      if (node?.kind !== "JS_OBJECT_EXPRESSION") return;
      if (identifier(unwrap(input))) {
        const declaration = variableDeclaration(context, input);
        const key = declaration?.ancestors().map(({ text }) => text).slice(0, 2).join("\0") + "\0" + declaration?.text;
        if (inspections.has(key)) return;
        inspections.add(key);
      }
      for (const property of node.members) {
        const key = propertyKey(property);
        if (key === "retry") report("noFlakeMasking", context, property, retryMessage);
        else if (key && keys.has(key)) timeouts.push(property);
      }
    }

    function inspectPlaywright(nodes: readonly AnyJsAstNode[], keys: ReadonlySet<string>) {
      let retry: AnyJsAstNode | undefined;
      for (const input of nodes) {
        const node = unwrap(input);
        if (node?.kind !== "JS_OBJECT_EXPRESSION") continue;
        for (const property of node.members) {
          if (property.kind !== "JS_PROPERTY_OBJECT_MEMBER" && property.kind !== "JS_SHORTHAND_PROPERTY_OBJECT_MEMBER") continue;
          const key = propertyKey(property);
          const value = property.kind === "JS_PROPERTY_OBJECT_MEMBER" ? unwrap(property.value) : undefined;
          if (key === "retries") retry = zero(value) ? undefined : property;
          else if (key && keys.has(key)) timeouts.push(property);
          else if (key === "projects" && value?.kind === "JS_ARRAY_EXPRESSION" && keys === playwrightTimeouts) {
            for (const project of value.elements) inspectPlaywright([project], keys);
          }
        }
      }
      if (retry) report("noFlakeMasking", context, retry, retryMessage);
    }

    root.walk(candidates, (node) => {
      if (node.kind === "JS_PROPERTY_OBJECT_MEMBER") {
        if (propertyKey(node) === "test" && unwrap(node.value)?.kind === "JS_OBJECT_EXPRESSION") inspect(node.value, configTimeouts);
        return;
      }
      const callee = unwrap(node.callee);
      const object = memberObject(callee);
      const method = callee?.kind === "JS_STATIC_MEMBER_EXPRESSION" ? memberName(callee) : undefined;
      const args = node.arguments?.args ?? [];
      const [first, second, third] = args;
      if (method === "setConfig" && identifier(object) === "vi") {
        if (unwrap(first)?.kind === "JS_OBJECT_EXPRESSION") inspect(first, configTimeouts);
      } else if (method === "retryTimes" && identifier(object) === "jest") {
        if (!zero(first)) report("noFlakeMasking", context, node, retryMessage);
      } else if (identifier(callee) && importedFrom(context, callee)?.module === "@playwright/test" &&
          importedFrom(context, callee)?.name === "defineConfig") {
        inspectPlaywright(args, playwrightTimeouts);
      } else if (method === "configure" && object?.kind === "JS_STATIC_MEMBER_EXPRESSION" &&
          memberName(object) === "describe" && testApi(context, object)) {
        if (first) inspectPlaywright([first], testTimeouts);
      } else if (method === "setTimeout" || method === "slow") {
        const value = unwrap(first);
        if (method === "slow" && (value?.kind === "JS_STRING_LITERAL_EXPRESSION" || value?.kind === "JS_TEMPLATE_EXPRESSION")) return;
        const info = object?.kind === "JS_CALL_EXPRESSION" ? unwrap(object.callee) : undefined;
        const target = info?.kind === "JS_STATIC_MEMBER_EXPRESSION" && memberName(info) === "info" ? memberObject(info) : object;
        if (testFunctions.has(testApi(context, target) ?? "") || testInfo(context, object)) timeouts.push(node);
      } else if (!ignoredMethods.has(method ?? "") && testFunctions.has(testApi(context, callee) ?? "")) {
        const options = resolveConst(context, second);
        const last = resolveConst(context, third);
        inspect(second, testTimeouts);
        inspect(third, testTimeouts);
        if (third && options?.kind !== "JS_OBJECT_EXPRESSION" && last?.kind !== "JS_OBJECT_EXPRESSION" && !functionLike(last)) {
          timeouts.push(third);
        }
      }
    });
    reportCount("noFlakeMasking", context, root, timeouts,
      "Do not raise a test's timeout. Wait on the event the test depends on, or move slow shared setup into a beforeAll hook.",
      "test timeout bumps");
  },
});
