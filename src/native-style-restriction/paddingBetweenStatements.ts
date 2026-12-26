import { ast, defineRule, nodeKinds, type AnyJsAstNode, type JsAstElement } from "@biomejs/runtime/plugin";
import { editorRule, reporter, type NativeSetting } from "./support.js";

const imports = nodeKinds("JS_IMPORT", "TS_IMPORT_EQUALS_DECLARATION");
const awaits = nodeKinds("JS_AWAIT_EXPRESSION");
const declarations = nodeKinds("JS_VARIABLE_STATEMENT", "JS_VARIABLE_DECLARATION_CLAUSE");
const overloads = nodeKinds("TS_DECLARE_FUNCTION_DECLARATION", "TS_DECLARE_FUNCTION_EXPORT_DEFAULT_DECLARATION");
const implementations = nodeKinds("JS_FUNCTION_DECLARATION", "JS_FUNCTION_EXPORT_DEFAULT_DECLARATION");
const message = "Separate these statements with a blank line.";

function unwrap(node: AnyJsAstNode | undefined) {
  while (node?.kind === "JS_PARENTHESIZED_EXPRESSION") node = node.expression;
  return node;
}

function declaration(statement: AnyJsAstNode) {
  if (statement.kind !== "JS_EXPORT") return statement;
  const clause = statement.exportClause;
  if (clause?.kind === "JS_EXPORT_DEFAULT_DECLARATION_CLAUSE" || clause?.kind === "TS_EXPORT_DECLARE_CLAUSE") {
    return clause.declaration;
  }
  return clause;
}

function isAssertion(statement: AnyJsAstNode) {
  if (statement.kind !== "JS_EXPRESSION_STATEMENT") return false;
  const outer = unwrap(statement.expression);
  if (outer?.kind !== "JS_CALL_EXPRESSION") return false;
  // The Baseline requires a call on what expect() returned, so a bare expect(value) is not an assertion.
  let expression = unwrap(outer.callee);
  while (expression) {
    if (expression.kind === "JS_CALL_EXPRESSION") {
      const callee = unwrap(expression.callee);
      if (callee?.kind === "JS_IDENTIFIER_EXPRESSION" && callee.text === "expect") return true;
      expression = callee;
    } else if (expression.kind === "JS_STATIC_MEMBER_EXPRESSION" &&
               expression.member?.kind === "JS_NAME" &&
               !["resolves", "rejects", "poll"].includes(expression.member.text)) {
      expression = unwrap(expression.object);
    } else {
      break;
    }
  }
  return false;
}

function assignedObject(statement: AnyJsAstNode) {
  if (statement.kind !== "JS_EXPRESSION_STATEMENT") return;
  const expression = unwrap(statement.expression);
  if (expression?.kind !== "JS_ASSIGNMENT_EXPRESSION") return;
  const { left } = expression;
  if (left?.kind !== "JS_COMPUTED_MEMBER_ASSIGNMENT" && left?.kind !== "JS_STATIC_MEMBER_ASSIGNMENT") return;

  const path: string[] = [];
  let object = unwrap(left.object);
  while (object?.kind === "JS_STATIC_MEMBER_EXPRESSION" && object.member?.kind === "JS_NAME") {
    path.unshift(object.member.text);
    object = unwrap(object.object);
  }
  if (object?.kind === "JS_IDENTIFIER_EXPRESSION" || object?.kind === "JS_THIS_EXPRESSION") {
    return [object.text, ...path].join(".");
  }
}

function hasAwaitToken(node: AnyJsAstNode) {
  // Upstream also treats identifiers named await as a boundary.
  const pending: JsAstElement[] = [node];
  while (pending.length) {
    const element = pending.pop()!;
    if ("childrenWithTokens" in element) pending.push(...element.childrenWithTokens());
    else if (element.kind === "AWAIT_KW" || (element.kind === "IDENT" && element.text === "await")) return true;
  }
  return false;
}

function sameGroup(previous: AnyJsAstNode, next: AnyJsAstNode, gap: string) {
  if (imports.has(previous) && imports.has(next)) return true;
  const left = declaration(previous);
  const right = declaration(next);
  if (overloads.has(left) && (overloads.has(right) || implementations.has(right)) &&
      left.id?.text === right.id?.text) return true;
  if (!/\r|\n/u.test(gap) || /\r|\n/u.test(previous.text) || /\r|\n/u.test(next.text) ||
      previous.descendants(awaits).length || next.descendants(awaits).length ||
      hasAwaitToken(previous) || hasAwaitToken(next)) return false;
  if (declarations.has(left) && declarations.has(right)) return true;
  if (isAssertion(previous) && isAssertion(next)) return true;
  const object = assignedObject(previous);
  return object !== undefined && object === assignedObject(next);
}

export function configure(setting: NativeSetting) {
  const report = reporter("paddingBetweenStatements", setting);
  return defineRule({
    query: ast("JS_MODULE", "JS_SCRIPT", "TS_DECLARATION_MODULE", "JS_FUNCTION_BODY",
      "JS_BLOCK_STATEMENT", "JS_STATIC_INITIALIZATION_BLOCK_CLASS_MEMBER",
      "JS_CASE_CLAUSE", "JS_DEFAULT_CLAUSE", "TS_MODULE_BLOCK"),
    run(node) {
      const lists = node.children().filter((child) =>
        ["JS_STATEMENT_LIST", "JS_MODULE_ITEM_LIST", "JS_DIRECTIVE_LIST"].includes(child.kind));
      const statements = lists.flatMap((list) => list.children());
      for (let index = 1; index < statements.length; index++) {
        const previous = statements[index - 1];
        const next = statements[index];
        const trivia = [...previous.trailingTrivia(), ...next.leadingTrivia()];
        const all = trivia.map(({ text }) => text).join("");
        let start = 0;
        let end = all.length;
        let offset = 0;
        for (const piece of trivia) {
          if (piece.isComment()) {
            if (/\r|\n/u.test(all.slice(start, offset))) {
              end = offset;
              break;
            }
            start = offset + piece.text.length;
          }
          offset += piece.text.length;
        }
        const gap = all.slice(start, end);
        if (/\S/u.test(gap) || (gap.match(/\r\n|[\r\n]/gu)?.length ?? 0) > 1 ||
            sameGroup(previous, next, all)) continue;
        if (setting.paddingEdits) {
          report(next, JSON.stringify({ gap, suffix: all.slice(end) }));
        } else {
          report(next, message);
        }
      }
    },
  });
}

export const paddingBetweenStatements = editorRule("paddingBetweenStatements", "warn", configure);
