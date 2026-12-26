import type { AnyJsAstNode, SemanticRuleContext } from "@biomejs/runtime/plugin";
import { cookEscapes, identifier, keyName, memberName, stringValue, unwrap } from "../correctness/correctness-helpers.js";
import { bindingOf, importedFrom, memberObject, unwrapValue } from "./suspicious-helpers.js";

type Node = AnyJsAstNode;
type Context = SemanticRuleContext;

export const replacements = new Set([
  "mockImplementation",
  "mockImplementationOnce",
  "mockReturnValue",
  "mockReturnValueOnce",
  "mockResolvedValue",
  "mockResolvedValueOnce",
  "mockRejectedValue",
  "mockRejectedValueOnce",
  "mockReturnThis",
  "withImplementation",
  "mockStepResult",
  "mockStepError",
]);

const tauriMockMethods = new Set([
  "mockIPC",
  "mockWindows",
  "mockConvertFileSrc",
]);

export const frameworkReplacements = new Set([
  "stubGlobal",
  "mock",
  "module",
  "doMock",
  "unstable_mockModule",
  "importMock",
  "mockObject",
  "createMockFromModule",
  "genMockFromModule",
  "setMock",
  "replaceProperty",
  "enableAutomock",
]);

const frameworkSources = new Set([
  "vitest",
  "vite-plus/test",
  "@jest/globals",
  "@rstest/core",
  "effect-rstest",
]);

const frameworkNames = new Set(["vi", "vitest", "jest", "rs", "rstest"]);

export const replacementGlobals = new Set([
  "AbortController",
  "AbortSignal",
  "fetch",
  "isTauri",
  "__TAURI_INTERNALS__",
  "document",
  "CSS",
  "scrollTo",
  "scrollBy",
  "visualViewport",
  "addEventListener",
  "removeEventListener",
  "dispatchEvent",
  "CompressionStream",
  "DecompressionStream",
  "Worker",
  "SharedWorker",
  "WebSocket",
  "XMLHttpRequest",
  "ResizeObserver",
  "IntersectionObserver",
  "MutationObserver",
  "requestIdleCallback",
  "cancelIdleCallback",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "localStorage",
  "sessionStorage",
  "navigator",
  "Notification",
  "matchMedia",
  "open",
  "performance",
  "screen",
  "crypto",
  "Date",
  "FileReader",
  "BroadcastChannel",
  "innerWidth",
  "innerHeight",
  "devicePixelRatio",
]);

const documentReplacements = new Set([
  "querySelector",
  "querySelectorAll",
  "getElementById",
  "createElement",
  "addEventListener",
  "removeEventListener",
  "dispatchEvent",
  "visibilityState",
  "hidden",
  "hasFocus",
  "modelContext",
]);

const navigatorReplacements = new Set([
  "clipboard",
  "permissions",
  "storage",
  "serviceWorker",
  "gpu",
  "credentials",
  "userAgent",
  "userAgentData",
  "webdriver",
  "platform",
  "onLine",
  "modelContext",
]);

const storageReplacements = new Set([
  "getItem",
  "setItem",
  "removeItem",
  "clear",
  "key",
  "length",
]);

const nestedReplacements = new Map<string, ReadonlySet<string>>([
  [
    "FileReader.prototype",
    new Set([
      "abort",
      "readAsArrayBuffer",
      "readAsBinaryString",
      "readAsDataURL",
      "readAsText",
    ]),
  ],
  [
    "IntersectionObserver.prototype",
    new Set(["observe", "unobserve", "disconnect", "takeRecords"]),
  ],
  ["ResizeObserver.prototype", new Set(["observe", "unobserve", "disconnect"])],
  [
    "MutationObserver.prototype",
    new Set(["observe", "disconnect", "takeRecords"]),
  ],
  ["AbortController.prototype", new Set(["abort", "signal"])],
  ["AbortSignal", new Set(["abort", "any", "timeout"])],
  ["AbortSignal.prototype", new Set(["aborted", "reason", "throwIfAborted"])],
  ["Date", new Set(["now"])],
  ["Math", new Set(["random"])],
  ["performance", new Set(["now"])],
  ["crypto", new Set(["randomUUID", "getRandomValues"])],
  ["history", new Set(["pushState", "replaceState", "go", "back", "forward"])],
  ["Storage.prototype", storageReplacements],
  ["localStorage", storageReplacements],
  ["sessionStorage", storageReplacements],
  ["navigator.clipboard", new Set(["read", "readText", "write", "writeText"])],
  [
    "navigator.credentials",
    new Set(["get", "create", "store", "preventSilentAccess"]),
  ],
  ["navigator.permissions", new Set(["query"])],
  [
    "navigator.storage",
    new Set(["estimate", "persist", "persisted", "getDirectory"]),
  ],
  ["navigator.userAgentData", new Set(["getHighEntropyValues", "toJSON"])],
]);

export const workersTypes = new Set([
  "Env",
  "ExecutionContext",
  "DurableObjectState",
  "DurableObjectStorage",
  "KVNamespace",
  "D1Database",
  "R2Bucket",
  "Queue",
  "WorkflowStep",
  "WorkflowEvent",
  "Fetcher",
  "DurableObjectNamespace",
]);

export function bareName(node: Node | undefined) {
  if (node?.kind === "JS_IDENTIFIER_ASSIGNMENT") return node.nameToken;
  if (node?.kind === "JS_REFERENCE_IDENTIFIER") return node.valueToken;
  return identifier(node);
}

export function constant(context: Context, initial: Node | undefined) {
  let node = unwrapValue(initial);
  for (let depth = 0; node && bareName(node) && depth < 12; depth++) {
    const binding = bindingOf(context, node);
    const declared = binding?.syntax().parent;
    if (declared?.kind === "JS_FUNCTION_DECLARATION" && !binding?.allWrites().length) return declared;
    if (declared?.kind !== "JS_VARIABLE_DECLARATOR" || (binding?.allWrites().length ?? 0) > 0) break;
    const value = unwrapValue(declared.initializer?.expression);
    if (!value) break;
    node = value;
  }
  return node;
}

function literal(context: Context, input: Node | undefined) {
  const node = constant(context, input);
  if (node?.kind === "JS_TEMPLATE_EXPRESSION" && !node.tag && node.elements.every(
    ({ kind }) => kind === "JS_TEMPLATE_CHUNK_ELEMENT",
  )) return cookEscapes(node.elements.map(({ text }) => text).join(""));
  if (node?.kind === "JS_NUMBER_LITERAL_EXPRESSION") return node.valueToken;
  return stringValue(node);
}

export function property(context: Context, node: Node | undefined) {
  if (node?.kind === "JS_COMPUTED_MEMBER_EXPRESSION" || node?.kind === "JS_COMPUTED_MEMBER_ASSIGNMENT") {
    return literal(context, node.member);
  }
  if (node?.kind === "JS_STATIC_MEMBER_ASSIGNMENT") return node.member?.text.trim();
  return memberName(node);
}

export function objectKey(context: Context, node: Node | undefined) {
  if (node?.kind === "JS_COMPUTED_MEMBER_NAME") return literal(context, node.expression);
  return keyName(node);
}

export function receiver(node: Node | undefined) {
  if (node?.kind === "JS_STATIC_MEMBER_ASSIGNMENT" || node?.kind === "JS_COMPUTED_MEMBER_ASSIGNMENT") return unwrap(node.object);
  return memberObject(node);
}

export function destructured(context: Context, node: Node | undefined) {
  const binding = bindingOf(context, node);
  const member = binding?.syntax().parent;
  if ((binding?.allWrites().length ?? 0) > 0 || (member?.kind !== "JS_OBJECT_BINDING_PATTERN_PROPERTY" &&
      member?.kind !== "JS_OBJECT_BINDING_PATTERN_SHORTHAND_PROPERTY")) return;
  const declarator = member.parent?.parent?.parent;
  const object = declarator?.kind === "JS_VARIABLE_DECLARATOR" ? declarator.initializer?.expression : undefined;
  const key = member.kind === "JS_OBJECT_BINDING_PATTERN_PROPERTY" ? objectKey(context, member.member) : member.identifier?.text.trim();
  if (object && key) return { object, key };
}

export function importTarget(context: Context, input: Node | undefined) {
  const node = constant(context, input);
  const name = importedFrom(context, node);
  if (name) return name;
  const destructure = destructured(context, node);
  const object = destructure?.object ?? receiver(node);
  const key = destructure?.key ?? property(context, node);
  if (!object || !key) return;
  const imported = importedFrom(context, constant(context, object));
  if (imported?.name === "*") return { module: imported.module, name: key };
}

function framework(context: Context, input: Node | undefined) {
  const node = constant(context, input);
  const imported = importTarget(context, node);
  if (imported) {
    if (imported.module === "bun:test" && ["vi", "jest", "mock"].includes(imported.name)) return imported.name;
    if (["vitest", "vite-plus/test"].includes(imported.module) && ["vi", "vitest"].includes(imported.name)) return imported.name;
    if (imported.module === "@jest/globals" && imported.name === "jest") return imported.name;
    if (["@rstest/core", "effect-rstest"].includes(imported.module) && ["rs", "rstest"].includes(imported.name)) return imported.name;
    const receiver = destructured(context, node)?.object ?? memberObject(node);
    if (receiver && frameworkSources.has(imported.module) && frameworkNames.has(imported.name)) return imported.name;
  }
  const name = identifier(node);
  if (name && !bindingOf(context, node) && frameworkNames.has(name)) return name;
}

export function frameworkReplacement(context: Context, callee: Node | undefined, args: readonly (Node | undefined)[]) {
  const imported = importTarget(context, callee);
  if (imported?.module === "@tauri-apps/api/mocks" && tauriMockMethods.has(imported.name)) return true;
  const destructure = destructured(context, callee);
  const name = imported?.module === "bun:test" && imported.name === "mock"
    ? "fn" : destructure?.key ?? property(context, callee);
  if (!name) return false;
  if (replacements.has(name)) return true;
  const object = destructure?.object ?? receiver(callee);
  const api = framework(context, object);
  if (!api && !(imported?.module === "bun:test" && imported.name === "mock")) return false;
  if (name === "fn") {
    const first = unwrap(args[0]);
    return !!first && first.kind !== "JS_ARRAY_HOLE" && !(identifier(first) === "undefined" && !bindingOf(context, first));
  }
  if (!frameworkReplacements.has(name)) return false;
  const target = importTarget(context, object);
  const options = unwrap(args[1]);
  return !(["mock", "doMock", "mockObject"].includes(name) && args.length === 2 &&
    target?.module !== "bun:test" && api !== "jest" && options?.kind === "JS_OBJECT_EXPRESSION" && options.members.length === 1 &&
    options.members.some((member) => member.kind === "JS_PROPERTY_OBJECT_MEMBER" &&
      member.name?.kind === "JS_LITERAL_MEMBER_NAME" && keyName(member.name) === "spy" &&
      unwrap(member.value)?.kind === "JS_BOOLEAN_LITERAL_EXPRESSION" && member.value?.text.trim() === "true"));
}

export function isGlobal(context: Context, input: Node | undefined) {
  const node = constant(context, input);
  const name = bareName(node);
  return !!name && ["globalThis", "window", "global", "self"].includes(name) && !bindingOf(context, node);
}

export function nativePath(context: Context, input: Node | undefined, depth = 0): string | undefined {
  const node = constant(context, input);
  if (!node || depth > 16) return;
  const destructure = destructured(context, node);
  const object = destructure?.object ?? receiver(node);
  const key = destructure?.key ?? property(context, node);
  if (object && key) {
    if (isGlobal(context, object)) return key;
    const base = nativePath(context, object, depth + 1);
    return base ? `${base}.${key}` : undefined;
  }
  if (!bindingOf(context, node)) return bareName(node);
}

export function protectedProperties(context: Context, target: Node | undefined) {
  if (isGlobal(context, target)) return replacementGlobals;
  const name = nativePath(context, target);
  if (name === "document" || name === "Document.prototype") return documentReplacements;
  if (name === "navigator" || name === "Navigator.prototype") return navigatorReplacements;
  return nestedReplacements.get(name ?? "");
}

export function invocation(context: Context, callee: Node | undefined, input: readonly Node[]) {
  let target = constant(context, callee);
  let args: readonly Node[] = input;
  for (let depth = 0; target && depth < 12; depth++) {
    if (target.kind === "JS_CALL_EXPRESSION") {
      const bound = constant(context, target.callee);
      if (property(context, bound) !== "bind") break;
      args = [...(target.arguments?.args.slice(1) ?? []), ...args];
      target = constant(context, receiver(bound));
    } else if (nativePath(context, target) === "Reflect.apply") {
      const [fn, , list] = args;
      if (!fn) break;
      const values = constant(context, list);
      args = values?.kind === "JS_ARRAY_EXPRESSION" ? values.elements : [];
      target = constant(context, fn);
    } else {
      const destructure = destructured(context, target);
      const object = destructure?.object ?? receiver(target);
      if (!object) break;
      const method = destructure?.key ?? property(context, target);
      if (method === "call") args = args.slice(1);
      else if (method === "apply") {
        const values = constant(context, args[1]);
        args = values?.kind === "JS_ARRAY_EXPRESSION" ? values.elements : [];
      } else break;
      target = constant(context, object);
    }
  }
  return { callee: target, args };
}

export function protectedMutation(context: Context, mutation: string | undefined, args: readonly Node[]) {
  const [target, key, ...sources] = args;
  const protectedKeys = protectedProperties(context, target);
  if (!protectedKeys) return false;
  switch (mutation) {
    case "Object.defineProperty":
    case "Reflect.defineProperty":
    case "Reflect.set":
    case "Reflect.deleteProperty":
      return protectedKeys.has(literal(context, key) ?? "");
    case "Object.defineProperties":
      return definesKey(context, key, protectedKeys);
    case "Object.assign":
      return [key, ...sources].some((node) => definesKey(context, node, protectedKeys));
    default:
      return false;
  }
}

function definesKey(context: Context, input: Node | undefined, keys: ReadonlySet<string>, depth = 0): boolean {
  const node = constant(context, input);
  if (!node || depth > 12) return false;
  const search = (value: Node | undefined) => definesKey(context, value, keys, depth + 1);
  if (node.kind === "JS_CONDITIONAL_EXPRESSION") return search(node.consequent) || search(node.alternate);
  if (node.kind === "JS_LOGICAL_EXPRESSION") return search(node.left) || search(node.right);
  if (node.kind === "JS_SEQUENCE_EXPRESSION") return search(node.right);
  if (node.kind !== "JS_OBJECT_EXPRESSION") return false;
  return node.members.some((member) => {
    switch (member.kind) {
      case "JS_SPREAD":
        return definesKey(context, member.argument, keys, depth + 1);
      case "JS_SHORTHAND_PROPERTY_OBJECT_MEMBER":
        return keys.has(member.name?.valueToken ?? "");
      case "JS_PROPERTY_OBJECT_MEMBER":
      case "JS_METHOD_OBJECT_MEMBER":
      case "JS_GETTER_OBJECT_MEMBER":
      case "JS_SETTER_OBJECT_MEMBER":
        return keys.has(objectKey(context, member.name) ?? "");
      default:
        return false;
    }
  });
}
