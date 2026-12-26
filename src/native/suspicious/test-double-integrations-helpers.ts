import type { AnyJsAstNode, SemanticRuleContext } from "@biomejs/runtime/plugin";
import { bindingOf, callbackCall, functionLike, parameters, sameSyntax } from "./suspicious-helpers.js";
import {
  constant, destructured, importTarget, invocation, isGlobal, nativePath, objectKey, property, receiver,
} from "./test-double-helpers.js";

type Node = AnyJsAstNode;
type Context = SemanticRuleContext;
export type AppFactory = { name: string; from: string };

function functionBody(node: Node | undefined) {
  if (node?.kind === "JS_ARROW_FUNCTION_EXPRESSION" || node?.kind === "JS_FUNCTION_EXPRESSION" ||
      node?.kind === "JS_FUNCTION_DECLARATION") return node.body;
}

function parameter(context: Context, node: Node | undefined) {
  const syntax = bindingOf(context, node)?.syntax();
  if (!syntax) return;
  const parent = syntax.parent;
  const formal = parent?.kind === "JS_FORMAL_PARAMETER" ? parent : syntax;
  const owner = formal === syntax ? parent : formal.parent?.parent?.parent;
  if (!owner) return;
  const index = parameters(owner).findIndex((parameter) => sameSyntax(parameter, formal));
  return { formal, owner, index };
}

export function workerBinding(context: Context, input: Node | undefined, depth = 0): boolean {
  const node = constant(context, input);
  if (!node || depth > 16) return false;
  const imported = importTarget(context, node);
  if (imported?.module === "cloudflare:workers" && imported.name === "env") return true;
  const param = parameter(context, node);
  if (param && param.index >= 0 && param.index < 2) {
    const call = callbackCall(param.owner);
    const runner = call && invocation(context, call.callee, call.arguments?.args ?? []);
    const imported = importTarget(context, runner?.callee);
    if (imported?.module === "cloudflare:test" && imported.name === "runInDurableObject" &&
        sameSyntax(runner?.args[1], param.owner)) return true;
  }
  return workerBinding(context, destructured(context, node)?.object ?? receiver(node), depth + 1);
}

export function containsFunction(context: Context, input: Node | undefined, depth = 0): boolean {
  const node = constant(context, input);
  if (!node || depth > 20) return false;
  if (functionLike(node) || node.kind === "JS_METHOD_OBJECT_MEMBER" ||
      node.kind === "JS_GETTER_OBJECT_MEMBER" || node.kind === "JS_SETTER_OBJECT_MEMBER") return true;
  switch (node.kind) {
    case "JS_CALL_EXPRESSION": {
      const callee = constant(context, node.callee);
      const object = receiver(callee);
      return property(context, callee) === "bind" && constant(context, object)?.kind !== "JS_OBJECT_EXPRESSION" &&
        containsFunction(context, object, depth + 1);
    }
    case "JS_OBJECT_EXPRESSION":
      return node.members.some((member) => containsFunction(context, fieldValue(member), depth + 1));
    case "JS_CONDITIONAL_EXPRESSION":
      return containsFunction(context, node.consequent, depth + 1) || containsFunction(context, node.alternate, depth + 1);
    case "JS_LOGICAL_EXPRESSION":
      return containsFunction(context, node.left, depth + 1) || containsFunction(context, node.right, depth + 1);
    case "JS_SEQUENCE_EXPRESSION":
      return containsFunction(context, node.right, depth + 1);
    default: return false;
  }
}

function fieldValue(node: Node) {
  if (node.kind === "JS_PROPERTY_OBJECT_MEMBER") return node.value;
  if (node.kind === "JS_SHORTHAND_PROPERTY_OBJECT_MEMBER") return node.name;
  if (node.kind === "JS_SPREAD") return node.argument;
  if (node.kind === "JS_METHOD_OBJECT_MEMBER" || node.kind === "JS_GETTER_OBJECT_MEMBER" ||
      node.kind === "JS_SETTER_OBJECT_MEMBER") return node;
}

function fieldName(context: Context, node: Node) {
  if (node.kind === "JS_SHORTHAND_PROPERTY_OBJECT_MEMBER") return node.name?.valueToken;
  if (node.kind === "JS_PROPERTY_OBJECT_MEMBER" || node.kind === "JS_METHOD_OBJECT_MEMBER" ||
      node.kind === "JS_GETTER_OBJECT_MEMBER" || node.kind === "JS_SETTER_OBJECT_MEMBER") return objectKey(context, node.name);
}

export function rawResponse(context: Context, input: Node | undefined, includeMsw = false, depth = 0): boolean {
  const node = constant(context, input);
  if (!node || depth > 24) return false;
  const visit = (value: Node | undefined) => rawResponse(context, value, includeMsw, depth + 1);
  switch (node.kind) {
    case "JS_NEW_EXPRESSION": {
      const imported = importTarget(context, node.callee);
      return nativePath(context, node.callee) === "Response" ||
        (includeMsw && imported?.module === "msw" && imported.name === "HttpResponse");
    }
    case "JS_CALL_EXPRESSION": {
      const { callee, args } = invocation(context, node.callee, node.arguments?.args ?? []);
      const path = nativePath(context, callee);
      if (path === "Promise.resolve") return visit(args[0]);
      if (["Response.json", "Response.redirect", "Response.error"].includes(path ?? "")) return true;
      const imported = importTarget(context, receiver(callee));
      if (includeMsw && imported?.module === "msw" && imported.name === "HttpResponse" &&
          ["json", "text", "html", "xml", "arrayBuffer", "formData", "error", "redirect", "bytes"].includes(property(context, callee) ?? "")) return true;
      return visit(functionBody(callee));
    }
    case "JS_FUNCTION_DECLARATION":
    case "JS_FUNCTION_EXPRESSION":
    case "JS_ARROW_FUNCTION_EXPRESSION":
      return visit(node.body);
    case "JS_METHOD_OBJECT_MEMBER":
    case "JS_GETTER_OBJECT_MEMBER":
      return visit(node.body);
    case "JS_FUNCTION_BODY":
    case "JS_BLOCK_STATEMENT":
      return node.statements.some((statement) => statement.kind !== "JS_FUNCTION_DECLARATION" && visit(statement));
    case "JS_RETURN_STATEMENT":
    case "JS_AWAIT_EXPRESSION":
      return visit(node.argument);
    case "JS_IF_STATEMENT":
      return visit(node.consequent) || visit(node.elseClause?.alternate);
    case "JS_CONDITIONAL_EXPRESSION":
      return visit(node.consequent) || visit(node.alternate);
    case "JS_LOGICAL_EXPRESSION":
      return visit(node.left) || visit(node.right);
    case "JS_SEQUENCE_EXPRESSION":
      return visit(node.right);
    case "JS_SWITCH_STATEMENT":
      return node.cases.some((branch) => branch.consequent.some(visit));
    case "JS_TRY_STATEMENT":
    case "JS_TRY_FINALLY_STATEMENT":
      return visit(node.body) || visit(node.catchClause?.body) ||
        (node.kind === "JS_TRY_FINALLY_STATEMENT" && visit(node.finallyClause?.body));
    default: return false;
  }
}

export function rawServiceBindings(context: Context, input: Node | undefined, depth = 0): boolean {
  const node = constant(context, input);
  return depth < 20 && node?.kind === "JS_OBJECT_EXPRESSION" &&
    node.members.some((member) => member.kind === "JS_SPREAD" ?
      rawServiceBindings(context, member.argument, depth + 1) : rawResponse(context, fieldValue(member)));
}

function returned(node: Node | undefined) {
  const body = functionBody(node);
  return body?.kind === "JS_FUNCTION_BODY" ? body.statements.flatMap((statement) =>
    statement.kind === "JS_RETURN_STATEMENT" && statement.argument ? [statement.argument] : []) : body ? [body] : [];
}

export function localResults(context: Context, input: Node | undefined, path: readonly string[] = [], depth = 0): Node[] {
  const node = constant(context, input);
  if (!node || depth > 16) return [];
  const resolve = (value: Node | undefined, keys = path) => localResults(context, value, keys, depth + 1);
  const member = destructured(context, node);
  if (member) return resolve(member.object, [member.key, ...path]);
  if (node.kind === "JS_CALL_EXPRESSION") {
    const { callee } = invocation(context, node.callee, node.arguments?.args ?? []);
    if (functionLike(callee)) return returned(callee).flatMap((result) => resolve(result));
  }
  const key = property(context, node);
  const object = receiver(node);
  if (key && object) return resolve(object, [key, ...path]);
  if (node.kind === "JS_CONDITIONAL_EXPRESSION") return [...resolve(node.consequent), ...resolve(node.alternate)];
  if (node.kind === "JS_OBJECT_EXPRESSION" && path.length) {
    const [key, ...rest] = path;
    return node.members.flatMap((field) => field.kind === "JS_SPREAD" ? resolve(field.argument) :
      fieldName(context, field) === key ? resolve(fieldValue(field), rest) : []);
  }
  const param = parameter(context, node);
  const values: Node[] = [];
  if (param?.owner.kind === "JS_FUNCTION_DECLARATION" && param.owner.id?.kind === "JS_IDENTIFIER_BINDING") {
    const binding = context.model.asBinding(param.owner.id);
    for (const read of binding?.allReads() ?? []) {
      const expression = read.syntax().parent;
      const call = expression?.parent;
      if (call?.kind === "JS_CALL_EXPRESSION" && sameSyntax(expression, call.callee)) {
        values.push(...resolve(call.arguments?.args[param.index]));
      }
    }
  }
  if (!path.length) values.push(node);
  return values;
}

export function effectiveOption(context: Context, input: Node | undefined, name: string, depth = 0): Node | false | undefined {
  const node = constant(context, input);
  if (node?.kind !== "JS_OBJECT_EXPRESSION" || depth > 16) return;
  for (const member of node.members.toReversed()) {
    if (member.kind === "JS_SPREAD") {
      const value = effectiveOption(context, member.argument, name, depth + 1);
      if (value !== false) return value;
    } else {
      const key = fieldName(context, member);
      if (!key) return;
      if (key === name) return fieldValue(member);
    }
  }
  return false;
}

const honoMethods = new Set(["use", "route", "get", "post", "put", "patch", "delete", "all", "on", "basePath", "notFound", "onError"]);

export function honoReceiver(context: Context, input: Node | undefined, file: string, factories: readonly AppFactory[], depth = 0): boolean {
  if (depth > 16) return false;
  return localResults(context, input).some((node) => {
    if (node.kind === "JS_NEW_EXPRESSION") {
      const imported = importTarget(context, node.callee);
      return (imported?.module === "hono" && imported.name === "Hono") ||
        (imported?.module === "@hono/zod-openapi" && imported.name === "OpenAPIHono");
    }
    if (node.kind === "JS_CALL_EXPRESSION") {
      const { callee } = invocation(context, node.callee, node.arguments?.args ?? []);
      const imported = importTarget(context, callee);
      return factories.some(({ name, from }) => imported?.module === from && imported.name === name) ||
        (callee?.kind === "JS_CALL_EXPRESSION" && honoReceiver(context, callee, file, factories, depth + 1)) ||
        (honoMethods.has(property(context, callee) ?? "") && honoReceiver(context, receiver(callee), file, factories, depth + 1));
    }
    const imported = importTarget(context, node);
    return /(?:^|\/)src\/workers\/[^/]+\/(?:tests?|__tests__)\//u.test(file) &&
      imported?.name === "default" && /^(?:\.\.\/)+src(?:\/index(?:\.[cm]?[jt]s)?)?$/u.test(imported.module);
  });
}

export function handwrittenBindings(context: Context, input: Node | undefined, depth = 0): Node[] {
  if (depth > 16) return [];
  return localResults(context, input).flatMap((node) => {
    if (node.kind !== "JS_OBJECT_EXPRESSION") return [];
    const results: Node[] = [];
    for (const member of node.members) {
      if (member.kind === "JS_SPREAD") results.push(...handwrittenBindings(context, member.argument, depth + 1));
      else if (/^[A-Z][A-Z0-9_]*$/u.test(fieldName(context, member) ?? "") &&
          containsFunction(context, fieldValue(member))) {
        results.push(node);
        break;
      }
    }
    return results;
  });
}

const playwrightModules = new Set(["@playwright/test", "playwright", "playwright-core"]);
function playwrightType(context: Context, node: Node | undefined, names: readonly string[]) {
  const declared = bindingOf(context, node)?.syntax().parent;
  const annotation = declared?.kind === "JS_FORMAL_PARAMETER" ? declared.typeAnnotation :
    declared?.kind === "JS_VARIABLE_DECLARATOR" ? declared.variableAnnotation : undefined;
  if (annotation?.kind !== "TS_TYPE_ANNOTATION" || annotation.ty?.kind !== "TS_REFERENCE_TYPE") return false;
  const imported = importTarget(context, annotation.ty.name);
  return imported && playwrightModules.has(imported.module) && names.includes(imported.name);
}

function playwrightObject(context: Context, input: Node | undefined, depth = 0): boolean {
  if (depth > 16) return false;
  const types = ["Page", "BrowserContext", "Browser", "BrowserType"];
  const node = constant(context, input);
  if (!node) return false;
  if (playwrightType(context, input, types) || playwrightType(context, node, types)) return true;
  const imported = importTarget(context, node);
  if (imported && playwrightModules.has(imported.module) && ["chromium", "firefox", "webkit"].includes(imported.name)) return true;
  if (node.kind === "JS_AWAIT_EXPRESSION") return playwrightObject(context, node.argument, depth + 1);
  if (node.kind === "JS_CONDITIONAL_EXPRESSION") return playwrightObject(context, node.consequent, depth + 1) ||
    playwrightObject(context, node.alternate, depth + 1);
  if (node.kind === "JS_CALL_EXPRESSION") {
    const { callee } = invocation(context, node.callee, node.arguments?.args ?? []);
    return ["launch", "launchPersistentContext", "connect", "connectOverCDP", "newContext", "newPage"]
      .includes(property(context, callee) ?? "") && playwrightObject(context, receiver(callee), depth + 1);
  }
  return false;
}

export function playwrightRoute(context: Context, input: Node | undefined) {
  if (playwrightType(context, input, ["Route"])) return true;
  const node = constant(context, input);
  const param = parameter(context, node);
  if (param?.index !== 0) return false;
  const call = callbackCall(param.owner);
  if (!call) return false;
  const { callee, args } = invocation(context, call.callee, call.arguments?.args ?? []);
  return sameSyntax(args[1], param.owner) && property(context, callee) === "route" &&
    playwrightObject(context, receiver(callee));
}

export function staticRouteResponse(context: Context, input: Node | undefined, field = false, depth = 0): boolean {
  const node = constant(context, input);
  if (!node || depth > 16) return false;
  if (node.kind === "JS_CONDITIONAL_EXPRESSION") {
    return staticRouteResponse(context, node.consequent, field, depth + 1) ||
      staticRouteResponse(context, node.alternate, field, depth + 1);
  }
  if (node.kind === "JS_LOGICAL_EXPRESSION") {
    return staticRouteResponse(context, node.left, field, depth + 1) ||
      staticRouteResponse(context, node.right, field, depth + 1);
  }
  if (field && (node.kind.endsWith("_LITERAL_EXPRESSION") ||
      ["JS_OBJECT_EXPRESSION", "JS_TEMPLATE_EXPRESSION", "JS_ARRAY_EXPRESSION"].includes(node.kind))) return true;
  return node.kind === "JS_OBJECT_EXPRESSION" && node.members.some((member) => member.kind === "JS_SPREAD"
    ? staticRouteResponse(context, member.argument, false, depth + 1)
    : ["body", "json", "status", "contentType"].includes(fieldName(context, member) ?? "") &&
      staticRouteResponse(context, fieldValue(member), true, depth + 1));
}

export function nativeFetchType(context: Context, node: Node | undefined, depth = 0): boolean {
  if (!node || depth > 12) return false;
  if (node.kind === "TS_TYPEOF_TYPE") {
    const target = node.expressionName;
    return nativePath(context, target) === "fetch" ||
      target?.kind === "TS_QUALIFIED_NAME" && isGlobal(context, target.left) && target.right?.valueToken === "fetch";
  }
  if (node.kind === "TS_REFERENCE_TYPE") {
    const declaration = bindingOf(context, node.name)?.syntax().parent;
    return declaration?.kind === "TS_TYPE_ALIAS_DECLARATION" && nativeFetchType(context, declaration.ty, depth + 1);
  }
  return node.kind === "TS_TYPE_ANNOTATION" && nativeFetchType(context, node.ty, depth + 1);
}
