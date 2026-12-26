import type { AnyJsAstNode, SemanticRuleContext } from "@biomejs/runtime/plugin";

export const roots = ["JS_MODULE", "JS_SCRIPT", "TS_DECLARATION_MODULE"] as const;

export function identifier(node: AnyJsAstNode | undefined) {
  return node?.kind === "JS_IDENTIFIER_EXPRESSION" ? node.name?.valueToken : undefined;
}

export function unwrap(node: AnyJsAstNode | undefined) {
  while (node?.kind === "JS_PARENTHESIZED_EXPRESSION") node = node.expression;
  return node;
}

export function inlineFunction(node: AnyJsAstNode | undefined) {
  return node?.kind === "JS_ARROW_FUNCTION_EXPRESSION" || node?.kind === "JS_FUNCTION_EXPRESSION";
}

export function stringValue(node: AnyJsAstNode | undefined) {
  if (node?.kind === "JS_STRING_LITERAL_EXPRESSION") return unquote(node.valueToken);
}

export function unquote(value: string | undefined) {
  if (value === undefined || !/^["']/u.test(value)) return value;
  return cookEscapes(value.slice(1, -1));
}

export function cookEscapes(value: string) {
  return value.replace(/\\(?:u\{([\da-f]+)\}|u([\da-f]{4})|x([\da-f]{2})|(\r\n|[\s\S]))/giu,
    (_, point, unicode, byte, escaped) => {
      if (point || unicode || byte) {
        const code = Number.parseInt(point ?? unicode ?? byte, 16);
        return code <= 0x10ffff ? String.fromCodePoint(code) : "";
      }
      const escapes: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", "0": "\0" };
      return /^(?:\r\n|[\r\n\u2028\u2029])$/u.test(escaped) ? "" : escapes[escaped] ?? escaped;
    });
}

export function memberName(node: AnyJsAstNode | undefined) {
  if (node?.kind === "JS_STATIC_MEMBER_EXPRESSION") return node.member?.text.trim();
  if (node?.kind === "JS_COMPUTED_MEMBER_EXPRESSION") return stringValue(unwrap(node.member));
}

export function keyName(name: AnyJsAstNode | undefined) {
  if (name?.kind === "JS_LITERAL_MEMBER_NAME") return unquote(name.value);
  if (name?.kind !== "JS_COMPUTED_MEMBER_NAME") return;
  const expression = unwrap(name.expression);
  if (expression?.kind === "JS_NUMBER_LITERAL_EXPRESSION") return expression.valueToken;
  return stringValue(expression);
}

export function memberObject(node: AnyJsAstNode | undefined) {
  if (node?.kind === "JS_STATIC_MEMBER_EXPRESSION" || node?.kind === "JS_COMPUTED_MEMBER_EXPRESSION") {
    return unwrap(node.object);
  }
}

export function callRoot(node: AnyJsAstNode | undefined): string | undefined {
  node = unwrap(node);
  if (node?.kind === "JS_CALL_EXPRESSION") return callRoot(node.callee);
  if (node?.kind === "JS_TEMPLATE_EXPRESSION") return callRoot(node.tag);
  const object = memberObject(node);
  return identifier(node) ?? (object && callRoot(object));
}

export function callbackCall(node: AnyJsAstNode) {
  if (!inlineFunction(node)) return;
  const list = node.parent;
  const args = list?.parent;
  const call = args?.parent;
  if (call?.kind === "JS_CALL_EXPRESSION" && list?.kind === "JS_CALL_ARGUMENT_LIST") return call;
}

export function staticMethod(node: AnyJsAstNode | undefined, object: string, method: string) {
  node = unwrap(node);
  return node?.kind === "JS_STATIC_MEMBER_EXPRESSION" && identifier(unwrap(node.object)) === object &&
    memberName(node) === method;
}

export function reference(node: AnyJsAstNode | undefined) {
  node = unwrap(node);
  return node?.kind === "JS_IDENTIFIER_EXPRESSION" ? node.name :
    node?.kind === "JS_REFERENCE_IDENTIFIER" || node?.kind === "JS_IDENTIFIER_ASSIGNMENT" ? node : undefined;
}

export function chain(node: AnyJsAstNode | undefined) {
  const links: AnyJsAstNode[] = [];
  for (let current = unwrap(node); current; ) {
    links.push(current);
    if (current.kind === "JS_CALL_EXPRESSION") current = unwrap(current.callee);
    else if (current.kind === "JS_TEMPLATE_EXPRESSION" && current.tag) current = unwrap(current.tag);
    else current = memberObject(current);
  }
  return links;
}

export function parameters(node: AnyJsAstNode) {
  if (node.kind === "JS_ARROW_FUNCTION_EXPRESSION" || node.kind === "JS_FUNCTION_EXPRESSION" ||
      node.kind === "JS_FUNCTION_DECLARATION") {
    const parameters = node.parameters;
    return parameters?.kind === "JS_PARAMETERS" ? parameters.items : parameters ? [parameters] : [];
  }
  return [];
}

export function enclosingCallback(node: AnyJsAstNode, names: readonly string[]) {
  return node.ancestors().find((ancestor) => names.includes(callRoot(callbackCall(ancestor)?.callee) ?? ""));
}

export function unwrapValue(node: AnyJsAstNode | undefined) {
  node = unwrap(node);
  while (node?.kind === "TS_AS_EXPRESSION" || node?.kind === "TS_SATISFIES_EXPRESSION" ||
      node?.kind === "TS_NON_NULL_ASSERTION_EXPRESSION" || node?.kind === "TS_TYPE_ASSERTION_EXPRESSION") {
    node = unwrap(node.expression);
  }
  return node;
}

export function sameSyntax(a: AnyJsAstNode | undefined, b: AnyJsAstNode | undefined) {
  return a?.kind === b?.kind && a?.text === b?.text;
}

export function bindingOf({ model }: Pick<SemanticRuleContext, "model">, node: AnyJsAstNode | undefined) {
  const name = reference(node);
  return name && model.binding(name);
}

export function importedFrom(context: SemanticRuleContext, node: AnyJsAstNode | undefined) {
  const binding = bindingOf(context, node)?.syntax();
  const specifier = binding?.parent;
  let name: string | undefined;
  switch (specifier?.kind) {
    case "JS_NAMED_IMPORT_SPECIFIER": name = unquote(specifier.name?.text.trim()); break;
    case "JS_SHORTHAND_NAMED_IMPORT_SPECIFIER": name = binding?.text.trim(); break;
    case "JS_NAMESPACE_IMPORT_SPECIFIER": name = "*"; break;
    case "JS_DEFAULT_IMPORT_SPECIFIER": name = "default"; break;
    default: return;
  }
  const source = specifier.ancestors().find((ancestor) => ancestor.kind === "JS_IMPORT");
  const module = source?.importClause?.source;
  if (module?.kind === "JS_MODULE_SOURCE" && name) return { name, module: unquote(module.valueToken) ?? "" };
}

export function functionLike(node: AnyJsAstNode | undefined) {
  return node?.kind === "JS_FUNCTION_DECLARATION" || inlineFunction(node);
}

export function variableDeclaration(context: SemanticRuleContext, node: AnyJsAstNode | undefined) {
  return bindingOf(context, node)?.syntax().ancestors().find(
    (ancestor) => ancestor.kind === "JS_VARIABLE_DECLARATOR" || functionLike(ancestor),
  );
}

export function resolveConst(context: SemanticRuleContext, node: AnyJsAstNode | undefined) {
  let current = unwrapValue(node);
  for (let depth = 0; current && identifier(current) && depth < 5; depth++) {
    const binding = bindingOf(context, current);
    const declared = binding?.syntax().parent;
    if (declared?.kind === "JS_FUNCTION_DECLARATION") return declared;
    if (declared?.kind !== "JS_VARIABLE_DECLARATOR" || declared.parent?.parent?.kind !== "JS_VARIABLE_DECLARATION" ||
        declared.parent.parent.kindToken !== "const") break;
    const initializer = unwrapValue(declared.initializer?.expression);
    if (!initializer) break;
    current = initializer;
  }
  return current;
}
