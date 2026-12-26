import { ast, defineRule, nodeKinds, type AnyJsAstNode, type SemanticRuleContext } from "@biomejs/runtime/plugin";
import { bindingOf, functionLike, parameters, roots, unquote, unwrap, unwrapValue } from "../helpers/syntax.js";
import { ruleSupport } from "../helpers/rule-support.js";
import {
  bareName, constant, frameworkReplacement, importTarget, invocation, isGlobal, nativePath,
  objectKey, property, protectedMutation, protectedProperties, receiver, replacementGlobals, workersTypes,
} from "./test-double-helpers.js";
import {
  containsFunction, effectiveOption, handwrittenBindings, honoReceiver, localResults, nativeFetchType,
  playwrightRoute, rawResponse, rawServiceBindings, staticRouteResponse, workerBinding,
} from "./test-double-integrations-helpers.js";

const rule = ruleSupport("noTestDoubles");
type Node = AnyJsAstNode;
type Context = SemanticRuleContext;
const imports = nodeKinds("JS_MODULE_SOURCE");
const candidates = nodeKinds(
  "JS_ASSIGNMENT_EXPRESSION", "JS_UNARY_EXPRESSION", "JS_CALL_EXPRESSION", "JS_NEW_EXPRESSION",
  "JS_OBJECT_EXPRESSION", "JS_PROPERTY_OBJECT_MEMBER", "JS_METHOD_OBJECT_MEMBER",
  "TS_AS_EXPRESSION", "TS_SATISFIES_EXPRESSION", "TS_TYPE_ASSERTION_EXPRESSION",
  "JS_CLASS_DECLARATION", "JS_CLASS_EXPRESSION", "JS_VARIABLE_DECLARATOR",
);

function identity(node: Node | undefined) {
  if (!node) return "";
  // Biome supplies fresh wrappers when walking back to a binding's declaration.
  return [node, ...node.ancestors().filter(({ kind }) => !kind.endsWith("_LIST") &&
    kind !== "JS_MODULE" && kind !== "JS_SCRIPT" && kind !== "TS_DECLARATION_MODULE")]
    .map(({ kind, text }) => kind + "\0" + text).join("\0");
}

function sameBinding(context: Context, a: Node | undefined, b: Node | undefined) {
  const left = bindingOf(context, a)?.syntax();
  return !!left && identity(left) === identity(b);
}

function sameMember(context: Context, a: Node | undefined, b: Node | undefined): boolean {
  let first = constant(context, a);
  let second = constant(context, b);
  const seen = new Set<string>();
  while (first && second && !seen.has(identity(first))) {
    const key = identity(first);
    if (key === identity(second)) return true;
    seen.add(key);
    if (bareName(first) && bareName(second)) {
      return bareName(first) === bareName(second) &&
        identity(bindingOf(context, first)?.syntax()) === identity(bindingOf(context, second)?.syntax());
    }
    const name = property(context, first);
    if (!receiver(first) || !receiver(second) || name === undefined || name !== property(context, second)) return false;
    first = constant(context, receiver(first));
    second = constant(context, receiver(second));
  }
  return false;
}

function delegates(context: Context, replacement: Node, saved: Node) {
  if ((replacement.kind !== "JS_FUNCTION_EXPRESSION" && replacement.kind !== "JS_FUNCTION_DECLARATION") ||
      replacement.asyncToken || replacement.starToken || !replacement.body) return false;
  const [parameter, ...rest] = parameters(replacement);
  if (rest.length || parameter?.kind !== "JS_REST_PARAMETER" || parameter.binding?.kind !== "JS_IDENTIFIER_BINDING") return false;
  const binding = parameter.binding;
  const statements = replacement.body.statements;
  const last = statements.at(-1);
  const result = last?.kind === "JS_RETURN_STATEMENT" ? unwrap(last.argument) : undefined;
  if (result?.kind !== "JS_CALL_EXPRESSION" || nativePath(context, result.callee) !== "Reflect.apply") return false;
  const args = result.arguments?.args ?? [];
  if (args.length !== 3 || !sameBinding(context, args[0], saved) || args[1]?.kind !== "JS_THIS_EXPRESSION" ||
      !sameBinding(context, args[2], binding)) return false;
  return statements.slice(0, -1).every((statement) => {
    const expression = statement.kind === "JS_EXPRESSION_STATEMENT" ? unwrap(statement.expression) : undefined;
    if (expression?.kind !== "JS_CALL_EXPRESSION") return false;
    const { callee, args } = invocation(context, expression.callee, expression.arguments?.args ?? []);
    if (sameBinding(context, receiver(callee), binding)) return false;
    const mutators = ["Reflect.set", "Reflect.defineProperty", "Reflect.deleteProperty",
      "Object.assign", "Object.defineProperty", "Object.defineProperties"];
    return !mutators.includes(nativePath(context, callee) ?? "") || !sameBinding(context, args[0], binding);
  });
}

export const noTestDoubles = defineRule({
  query: ast(...roots, { semantic: true }),
  run(root, context) {
    const file = rule.projectFile(context.filePath);
    const factories = rule.options.appFactories ?? [];
    let testCode = /(?:^|\/)(?:__tests__|tests?|testing|test-utils)(?:\/|$)|(?:^|[/.])(?:test|spec|fixture|mock|setup|commands)(?:\.[^/]*)?$/u.test(file);
    if (!testCode) {
      root.walk(imports, (node) => {
        if (node.ancestors().some(({ kind }) => kind === "JS_IMPORT") &&
            /^(?:vitest(?:\/|$)|vite-plus\/test$|@jest\/globals$|@rstest\/core$|effect-rstest$|node:test$|bun:test$)/u.test(unquote(node.valueToken) ?? "")) {
          testCode = true;
        }
      });
    }
    const config = /(?:^|\/)vitest(?:\.[\w-]+)*\.config\.[cm]?[jt]s$/u.test(file);
    const violations: Node[] = [];
    const reportedBindings = new Set<string>();
    const assignments: { order: number; node: Extract<Node, { kind: "JS_ASSIGNMENT_EXPRESSION" }> }[] = [];
    const savedMembers: { order: number; node: Extract<Node, { kind: "JS_VARIABLE_DECLARATOR" }> }[] = [];
    let nextOrder = 0;

    function recordOnce(implementation: Node, target: Node) {
      const key = identity(implementation);
      if (reportedBindings.has(key)) return;
      reportedBindings.add(key);
      violations.push(target);
    }

    root.walk(candidates, (node) => {
      const order = nextOrder++;
      switch (node.kind) {
        case "JS_CALL_EXPRESSION": {
          const { callee, args } = invocation(context, node.callee, node.arguments?.args ?? []);
          if (frameworkReplacement(context, callee, args)) violations.push(node);
          if (!testCode) break;
          const method = property(context, callee);
          const object = receiver(callee);
          if (method === "request" && args[2] && honoReceiver(context, object, file, factories)) {
            for (const value of handwrittenBindings(context, args[2])) recordOnce(value, value);
          }
          if (method === "fulfill" && playwrightRoute(context, object) && staticRouteResponse(context, args[0])) {
            violations.push(node);
          }
          const mutation = nativePath(context, callee);
          if (protectedMutation(context, mutation, args)) violations.push(node);
          const imported = importTarget(context, callee);
          if (imported?.module === "cloudflare:workers" && imported.name === "withEnv") {
            if (containsFunction(context, args[0])) violations.push(node);
          } else if (workerBinding(context, args[0])) {
            const inputs = mutation === "Object.assign" ? args.slice(1) :
              mutation === "Object.defineProperties" ? args.slice(1, 2) :
              ["Object.defineProperty", "Reflect.defineProperty", "Reflect.set"].includes(mutation ?? "") ? args.slice(2, 3) : [];
            if (inputs.some((value) => containsFunction(context, value))) violations.push(node);
          }
          break;
        }
        case "JS_ASSIGNMENT_EXPRESSION": {
          if (!testCode) break;
          if (node.operatorToken === "=") assignments.push({ order, node });
          const target = node.left;
          if ((replacementGlobals.has(bareName(target) ?? "") && !bindingOf(context, target)) ||
              protectedProperties(context, receiver(target))?.has(property(context, target) ?? "") ||
              (workerBinding(context, target) && containsFunction(context, node.right))) violations.push(node);
          break;
        }
        case "JS_UNARY_EXPRESSION":
          if (testCode && node.operatorToken === "delete" &&
              protectedProperties(context, receiver(unwrap(node.argument)))?.has(property(context, unwrap(node.argument)) ?? "")) {
            violations.push(node);
          }
          break;
        case "JS_OBJECT_EXPRESSION": {
          if (!testCode) break;
          const call = node.parent?.parent?.parent;
          const imported = call?.kind === "JS_CALL_EXPRESSION" ?
            importTarget(context, invocation(context, call.callee, call.arguments?.args ?? []).callee) : undefined;
          if (imported?.module === "cloudflare:workers" && imported.name === "withEnv") break;
          if (node.members.some((member) => member.kind === "JS_SPREAD" && workerBinding(context, member.argument)) &&
              containsFunction(context, node)) recordOnce(node, node);
          break;
        }
        case "TS_AS_EXPRESSION":
        case "TS_SATISFIES_EXPRESSION":
        case "TS_TYPE_ASSERTION_EXPRESSION": {
          const object = unwrapValue(node.expression);
          if (testCode && node.ty?.kind === "TS_REFERENCE_TYPE" && workersTypes.has(node.ty.name?.text.trim() ?? "") &&
              object?.kind === "JS_OBJECT_EXPRESSION" &&
              !object.members.some((member) => member.kind === "JS_SPREAD" && workerBinding(context, member.argument))) {
            recordOnce(object, node);
          }
          break;
        }
        case "JS_CLASS_EXPRESSION":
        case "JS_CLASS_DECLARATION":
          if (testCode && node.implementsClause?.types.some((type) =>
            type.kind === "TS_REFERENCE_TYPE" && workersTypes.has(type.name?.text.trim() ?? ""))) violations.push(node);
          break;
        case "JS_VARIABLE_DECLARATOR": {
          if (!testCode || node.id?.kind !== "JS_IDENTIFIER_BINDING") break;
          const value = unwrap(node.initializer?.expression);
          if (receiver(value)) savedMembers.push({ order, node });
          const implementation = constant(context, value);
          if (value && implementation && nativeFetchType(context, node.variableAnnotation) && rawResponse(context, implementation, true)) {
            recordOnce(implementation, value);
          }
          break;
        }
        case "JS_NEW_EXPRESSION": {
          if (!testCode) break;
          const imported = importTarget(context, node.callee);
          if (imported?.module !== "@knocklabs/node" || !["Knock", "default"].includes(imported.name)) break;
          for (const options of localResults(context, node.arguments?.args[0])) {
            const transport = effectiveOption(context, options, "fetch");
            if (transport && rawResponse(context, transport, true)) {
              recordOnce(constant(context, transport) ?? transport, transport);
              break;
            }
          }
          break;
        }
        case "JS_PROPERTY_OBJECT_MEMBER":
        case "JS_METHOD_OBJECT_MEMBER": {
          if (!config) break;
          const key = objectKey(context, node.name);
          const value = node.kind === "JS_PROPERTY_OBJECT_MEMBER" ? node.value : node;
          if ((key === "outboundService" && rawResponse(context, value)) ||
              (key === "serviceBindings" && rawServiceBindings(context, value))) violations.push(node);
          break;
        }
      }
    });

    for (const { order, node } of assignments) {
      const target = receiver(node.left);
      const replacement = constant(context, node.right);
      const name = property(context, node.left);
      if (!target || !replacement || !functionLike(replacement) || workerBinding(context, node.left) ||
          protectedProperties(context, target)?.has(name ?? "") ||
          (name?.startsWith("on") && (isGlobal(context, target) || nativePath(context, target) === "document"))) continue;
      const restored = savedMembers.some(({ order: savedOrder, node: saved }) => {
        if (savedOrder >= order || !saved.id || saved.id.kind !== "JS_IDENTIFIER_BINDING" ||
            !sameMember(context, saved.initializer?.expression, node.left) ||
            context.model.asBinding(saved.id)?.allWrites().length || delegates(context, replacement, saved.id)) return false;
        const binding = identity(saved.id);
        return assignments.some(({ order: restoreOrder, node: restore }) => restoreOrder > order &&
          identity(bindingOf(context, unwrap(restore.right))?.syntax()) === binding &&
          sameMember(context, restore.left, node.left));
      });
      if (restored) violations.push(node);
    }
    rule.reportCount(context.filePath, root, violations,
      "Do not replace test dependency behavior. Use the real implementation and MSW for network responses; spies must only observe.",
      "test doubles");
  },
});
