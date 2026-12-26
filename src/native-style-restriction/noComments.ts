import { ast, defineRule, nodeKinds, type AnyJsAstNode, type SemanticModel, type TriviaPiece } from "@biomejs/runtime/plugin";
import { absoluteFile, editorRule, reporter, roots, type NativeSetting } from "./support.js";

// Directive patterns from @interfere/landmines 0.5.0 (MIT).
const directives = [
  /^biome-ignore(?:-all|-start|-end)?(?:\s|$)/u,
  /^(?:eslint|oxlint)-(?:disable|enable)(?:-next-line|-line)?(?:\s|$)/u,
  /^@ts-(?:expect-error|ignore|nocheck|check)(?:\s|$)/u,
  /^(?:prettier|oxfmt)-ignore(?:-start|-end)?(?:\s|$)/u,
  /^(?:c8|v8|istanbul)\s+ignore\b/u,
  /^(?:@|#)__(?:PURE|NO_SIDE_EFFECTS|INLINE|NOINLINE)__$/u,
  /^@vite-ignore$/u,
  /^@(?:vitest|jest)-environment(?:-options)?\s+\S/u,
  /^@boundaries-ignore(?:\s|$)/u,
  /^webpack(?:ChunkName|Mode|Prefetch|Preload|Ignore|Include|Exclude|Exports|FetchPriority):/u,
  /^(?:@jsx|@jsxFrag|@jsxImportSource|@jsxRuntime)\s+\S/u,
  /^\/\s*<(?:reference|amd-module|amd-dependency)\s/u,
  /^#\s*source(?:Mapping)?URL=/u,
  /^nosemgrep(?:\s|:|$)/u,
  /^(?:SPDX-License-Identifier:|@license\b)/mu,
];

const typeDeclarations = nodeKinds("TS_INTERFACE_DECLARATION", "TS_TYPE_ALIAS_DECLARATION");
const documentationNodes = nodeKinds(
  "JS_PROPERTY_OBJECT_MEMBER", "JS_SHORTHAND_PROPERTY_OBJECT_MEMBER",
  "JS_PROPERTY_CLASS_MEMBER", "JS_METHOD_CLASS_MEMBER", "JS_GETTER_CLASS_MEMBER", "JS_SETTER_CLASS_MEMBER",
  "JS_CONSTRUCTOR_CLASS_MEMBER", "JS_METHOD_OBJECT_MEMBER", "JS_GETTER_OBJECT_MEMBER", "JS_SETTER_OBJECT_MEMBER",
  "TS_INTERFACE_DECLARATION", "TS_TYPE_ALIAS_DECLARATION", "TS_ENUM_MEMBER",
  "TS_PROPERTY_SIGNATURE_TYPE_MEMBER", "TS_METHOD_SIGNATURE_TYPE_MEMBER", "TS_CALL_SIGNATURE_TYPE_MEMBER",
  "TS_CONSTRUCT_SIGNATURE_TYPE_MEMBER", "TS_INDEX_SIGNATURE_TYPE_MEMBER",
  "TS_PROPERTY_SIGNATURE_CLASS_MEMBER", "TS_METHOD_SIGNATURE_CLASS_MEMBER", "TS_INDEX_SIGNATURE_CLASS_MEMBER",
);
const statementLists = nodeKinds("JS_MODULE_ITEM_LIST", "JS_STATEMENT_LIST");
const files = nodeKinds(...roots);
const implementationBodies = nodeKinds("JS_BLOCK_STATEMENT", "JS_FUNCTION_BODY", "JS_STATIC_INITIALIZATION_BLOCK_CLASS_MEMBER");

function value(comment: TriviaPiece) {
  return comment.text.startsWith("//") ? comment.text.slice(2) : comment.text.slice(2, -2);
}

function isDirective(comment: TriviaPiece) {
  const contents = value(comment).replace(/^!/u, "").replaceAll(/^\s*\*\s?/gmu, "").trim();
  return directives.some((pattern) => pattern.test(contents));
}

function isAllowedLine(comment: TriviaPiece, prefixes: readonly string[]) {
  if (!comment.text.startsWith("//")) return false;
  const contents = value(comment).trimStart();
  return prefixes.some((prefix) => contents.startsWith(`${prefix}:`) &&
    contents.slice(prefix.length + 1).trim() !== "");
}

function isPublicMember(node: AnyJsAstNode) {
  if (implementationBodies.has(node)) return false;
  if ("name" in node && typeof node.name === "object" && node.name?.kind === "JS_PRIVATE_CLASS_MEMBER_NAME") return false;
  if ("modifiers" in node && node.modifiers.some((modifier) =>
    modifier.kind === "TS_ACCESSIBILITY_MODIFIER" && /^(?:private|protected)$/u.test(modifier.text))) return false;
  return true;
}

function isTopLevel(node: AnyJsAstNode) {
  return statementLists.has(node.parent) && files.has(node.parent.parent);
}

function isArrowBody(parent: AnyJsAstNode, child: AnyJsAstNode) {
  return parent.kind === "JS_ARROW_FUNCTION_EXPRESSION" &&
    parent.body?.kind === child.kind && parent.body.text === child.text;
}

function key(node: AnyJsAstNode) {
  return `${node.kind}:${node.text}`;
}

function publicDeclarations(statements: readonly AnyJsAstNode[], model: SemanticModel, ambient: boolean) {
  const exposed = new Set<string>();
  const pending: AnyJsAstNode[] = [];
  const add = (node: AnyJsAstNode) => {
    const signature = key(node);
    if (exposed.has(signature)) return;
    exposed.add(signature);
    pending.push(node);
  };
  for (const binding of model.allExportedBindings()) {
    const declaration = binding.syntax().ancestors().find((node) =>
      statementLists.has(node.parent) && !implementationBodies.has(node.parent?.parent));
    if (declaration && isTopLevel(declaration)) add(declaration);
  }
  for (const statement of statements) {
    if (ambient || statement.kind === "JS_EXPORT" ||
      (statement.kind === "TS_DECLARE_STATEMENT" && ["TS_GLOBAL_DECLARATION", "TS_MODULE_DECLARATION",
        "TS_NAMESPACE_DECLARATION", "TS_EXTERNAL_MODULE_DECLARATION"].includes(statement.declaration?.kind ?? ""))) add(statement);
  }

  function findTypeReferences(node: AnyJsAstNode) {
    if (!isPublicMember(node)) return;
    if (node.kind === "TS_REFERENCE_TYPE" && node.name?.kind === "JS_REFERENCE_IDENTIFIER") {
      const binding = model.binding(node.name);
      const declaration = binding?.syntax().parent;
      if (typeDeclarations.has(declaration)) add(declaration);
    }
    for (const child of node.children()) {
      if (!isArrowBody(node, child)) findTypeReferences(child);
    }
  }
  while (pending.length) findTypeReferences(pending.pop()!);
  return exposed;
}

export function configure(setting: NativeSetting) {
  const report = reporter("noComments", setting);
  const prefixes = Array.isArray(setting.options.allow) ? setting.options.allow : ["WARNING"];
  const patterns = setting.options.publicApi?.map((pattern) => new RegExp(pattern, "u"));
  return defineRule({
    query: ast(...roots, { semantic: true }),
    run(root, { filePath, model }) {
      const file = absoluteFile(filePath, setting);
      const publicFile = !patterns || patterns.some((pattern) => pattern.test(file));
      const items = root.kind === "JS_SCRIPT" ? root.statements : root.items;
      const ambient = /\.d\.[cm]?ts$/u.test(file) &&
        items.every(({ kind }) => kind !== "JS_IMPORT" && kind !== "JS_EXPORT");
      const exposed = publicFile ? publicDeclarations(items, model, ambient) : new Set<string>();
      const message = "Remove this comment; express meaning in code and rationale in the PR. Keep functional directives, single-line WARNING: comments for dangerous recurring footguns, or TSDoc on exported public API symbols.";

      let comments: TriviaPiece[] = [];
      let anchor = false;
      function flush() {
        const doc = anchor ? comments.findLast((comment) => !isDirective(comment)) : undefined;
        for (const comment of comments) {
          if (isDirective(comment) || isAllowedLine(comment, prefixes) ||
              (comment === doc && comment.text.startsWith("/**") && !/@(?:internal|private)\b/u.test(comment.text))) continue;
          report(comment, message);
        }
        comments = [];
        anchor = false;
      }

      function visit(node: AnyJsAstNode, inherited: boolean) {
        const declaration = exposed.size > 0 && (
          isTopLevel(node) || typeDeclarations.has(node)
        ) && exposed.has(key(node));
        const visible = (inherited || declaration) && isPublicMember(node);
        if (visible && (declaration || documentationNodes.has(node))) anchor = true;
        for (const child of node.childrenWithTokens()) {
          if ("childrenWithTokens" in child) {
            visit(child, visible && !isArrowBody(node, child));
            continue;
          }
          // A doc before a nested export keyword documents no public member in the Baseline.
          if (visible && node.kind === "JS_EXPORT" && isTopLevel(node) && child.kind === "EXPORT_KW") anchor = true;
          comments.push(...child.leadingComments());
          flush();
          comments.push(...child.trailingComments());
        }
      }
      visit(root, false);
      flush();
    },
  });
}

export const noComments = editorRule("noComments", "error", configure);
