import { analyze } from "@typescript-eslint/scope-manager";
import { parseSync, visitorKeys } from "oxc-parser";
import type { ESTree, Scope, Visitor } from "@oxlint/plugins";
import type { ScriptBlock } from "./scripts.js";

export interface SourceCode {
  text: string;
  getScope(node: ESTree.Node): Scope;
}

export interface Diagnostic {
  node?: ESTree.Node;
  file?: string;
  messageId: string;
  data?: Record<string, string>;
}

export interface Context {
  cwd: string;
  filename: string;
  physicalFilename: string;
  sourceCode: SourceCode;
  options: readonly unknown[];
  report(diagnostic: Diagnostic): void;
}

export interface ProjectRule {
  meta: { type?: string; schema?: unknown; docs?: unknown; messages: Record<string, string> };
  create(context: Context): Visitor;
}

/** A rule whose verdict is about a folder rather than one file's syntax. */
export interface DirectoryRule {
  meta: ProjectRule["meta"];
  /** Whether the folder's verdict also depends on the folders inside it. */
  recursive: boolean;
  /** The folder a file is judged as part of, or undefined when the rule does not concern the file. */
  directoryOf(filename: string, root: string): string | undefined;
  inspect(context: DirectoryContext): void;
}

export interface DirectoryContext extends Pick<Context, "cwd" | "options"> {
  directory: string;
  /** Every covered file in the folder. */
  files: readonly string[];
  /** The files in the folder that this Check was asked about and could parse. */
  selected: readonly string[];
  report(diagnostic: { file: string; messageId: string; data?: Record<string, string> }): void;
}

export interface ManifestRule {
  meta: ProjectRule["meta"];
  inspect(context: Pick<Context, "cwd" | "options" | "report">, path: string): void;
}

export function defineRule(rule: ProjectRule): ProjectRule {
  return rule;
}

/** Files that hold JavaScript or TypeScript, whole or in script blocks. */
export const scriptFile = /\.(?:[cm]?[jt]sx?|vue|svelte|astro)$/iu;

export function formatMessage(
  name: string,
  { messages }: ProjectRule["meta"],
  messageId: string,
  data?: Record<string, string>,
): string {
  const template = messages[messageId];
  if (template === undefined) throw new Error(`Unknown message "${messageId}" in rule ${name}`);
  return template.replace(/\{\{(\w+)\}\}/gu, (match, key) => data?.[key] ?? match);
}

export function parseProjectSource(filename: string, text: string, block?: Omit<ScriptBlock, "text">) {
  const parsed = parseSync(filename, text, {
    // Biome enables JSX syntax in JavaScript files.
    lang: block?.language ?? (/\.[cm]?js$/iu.test(filename) ? "jsx" : undefined),
    astType: "ts",
    range: true,
    preserveParens: false,
    sourceType: /\.c[jt]s$/iu.test(filename)
      ? "commonjs"
      : block || /\.m[jt]s$/iu.test(filename)
        ? "module"
        : "unambiguous",
  });
  const errors = parsed.errors.filter(({ code }) => !(block?.allowReturn && code?.scope === "TS" && code.name === "1108"));
  if (errors.length) return { errors };

  // The parser and Baseline share the Oxc ESTree shape. Parent links are added
  // after scope analysis so the analyzer only sees the parser's own fields.
  const ast = parsed.program;
  const manager = analyze(ast as unknown as Parameters<typeof analyze>[0], {
    sourceType: ast.sourceType === "module" ? "module" : "script",
    globalReturn: ast.sourceType === "commonjs",
    childVisitorKeys: visitorKeys,
    lib: [],
  });
  const program = ast as unknown as ESTree.Program;
  const sourceCode: SourceCode = {
    text,
    getScope(node) {
      for (let current: ESTree.Node | null = node; current; current = current.parent) {
        const scope = manager.acquire(
          current as unknown as Parameters<typeof manager.acquire>[0],
          true,
        );
        if (scope) return scope as unknown as Scope;
      }
      throw new Error("Could not find a scope for the node");
    },
  };
  return { program, sourceCode };
}

export function visit(program: ESTree.Program, visitors: readonly Visitor[]) {
  const handlers = new Map<string, ((node: ESTree.Node) => void)[]>();
  for (const visitor of visitors) {
    for (const [event, handler] of Object.entries(visitor)) {
      const callbacks = handlers.get(event) ?? [];
      if (handler) callbacks.push(handler as (node: ESTree.Node) => void);
      handlers.set(event, callbacks);
    }
  }

  function* children(node: ESTree.Node): Generator<ESTree.Node> {
    const fields = node as unknown as Record<string, ESTree.Node | (ESTree.Node | null)[] | null>;
    for (const key of visitorKeys[node.type] ?? []) {
      const child = fields[key];
      if (Array.isArray(child)) {
        for (const item of child) if (item) yield item;
      } else if (child) {
        yield child;
      }
    }
  }

  function attachParents(node: ESTree.Node, parent: ESTree.Node | null) {
    Object.defineProperty(node, "parent", { value: parent, configurable: true });
    for (const child of children(node)) attachParents(child, node);
  }

  function walk(node: ESTree.Node) {
    for (const handler of handlers.get(node.type) ?? []) handler(node);
    for (const child of children(node)) walk(child);
    for (const handler of handlers.get(`${node.type}:exit`) ?? []) handler(node);
  }

  attachParents(program, null);
  walk(program);
}
