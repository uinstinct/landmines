import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { fixture } from "./fixture.js";

test("Check reports oversized source and skips generated and test files", () => {
  const code = "export const a = 1;\nexport const b = 2;\n";
  const project = fixture({
    "landmines.config.js": 'export default { presets: [], rules: { maxFileLines: ["warn", { max: 1 }] } };',
    "src/main.ts": code,
    "src/main.test.ts": code,
    "src/main.generated.ts": code,
  });
  try {
    const result = project.check();
    expect(result.code, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout).findings).toEqual([
      expect.objectContaining({
        rule: "maxFileLines",
        file: "src/main.ts",
        message: "This file has 2 lines (limit 1). Split it by responsibility.",
      }),
    ]);
  } finally {
    project.cleanup();
  }
});

// Source cases from @interfere/landmines 0.5.0 (MIT).
const inlined = [
  'const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");',
  'const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");',
  'const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");',
  'const hex = Array.from(bytes).map((byte) => { return byte.toString(16).padStart(2, "0"); }).join("");',
  'const table = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, "0"));',
  'const hex = Array.from(bytes).map(function (byte) { return byte.toString(16).padStart(2, "0"); }).join("");',
  'let hex = ""; for (const byte of bytes) { hex += byte.toString(16).padStart(2, "0"); }',
  'let hex = ""; for (let index = 0; index < bytes.length; index++) hex += bytes[index].toString(16).padStart(2, "0");',
  'const hex = bytes.reduce((text, byte) => text + byte.toString(16).padStart(2, "0"), "");',
];

const allowed = [
  'const flags = ctx.traceFlags.toString(16).padStart(2, "0");',
  'const id = index.toString(16).padStart(2, "0");',
  'const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(4, "0")).join("");',
  'const hex = Array.from(bytes, (byte) => byte.toString(2).padStart(2, "0")).join("");',
  'import { bytesToHex } from "./hex"; const hex = bytesToHex(bytes);',
  'const hex = items.map((item) => item.name.padStart(2, "0"));',
  'for (const item of items) { console.log(item); } const id = index.toString(16).padStart(2, "0");',
  'for (const id of [index.toString(16).padStart(2, "0")]) { console.log(id); }',
];

function checkFiles(rule: string, files: Record<string, string>, options = {}) {
  const project = fixture({
    "landmines.config.js": `export default ${JSON.stringify({ presets: [], rules: { [rule]: ["error", options] } })};`,
    ...files,
  });
  try {
    const result = project.check();
    expect(result.code, result.stderr).toBeLessThan(2);
    const findings = JSON.parse(result.stdout).findings as { rule: string; file: string; message: string }[];
    expect(findings.every((finding) => finding.rule === rule), result.stdout).toBe(true);
    expect(result.code).toBe(Number(findings.length > 0));
    return findings;
  } finally {
    project.cleanup();
  }
}

test("Check reports inline byte mapping and accepts standalone numeric formatting", () => {
  const files = Object.fromEntries([
    ...inlined.map((code, index) => [`bad/${index}.ts`, code]),
    ...allowed.map((code, index) => [`good/${index}.ts`, code]),
  ]);
  const findings = checkFiles("noInlineHexEncoding", files);
  expect(findings.map(({ file }) => file)).toEqual(inlined.map((_, index) => `bad/${index}.ts`));
  expect(findings.every(({ message }) => message.includes("toHex()"))).toBe(true);
});

const explicitReturns = [
  "function count(): number { return 1; }",
  "function count(obj: { count: number }): number { return obj.count; }",
  "const count = function (): number { return 1; };",
  "const count = (): number => 1;",
  "const count = (): number => { return 1; };",
  "async function count(): Promise<number> { return 1; }",
  "function* count(): Generator<number> { yield 1; }",
  "const counter = { count(): number { return 1; } };",
  "class Counter { count(): number { return 1; } }",
  "class Counter { get count(): number { return 1; } }",
  "export default function count(): number { return 1; }",
  "const items = [1].map((n): number => n + 1);",
  "Schema.suspend((value: number): number => value);",
  "function count(): number { return isEven(2) ? 1 : 0; }\nfunction isEven(n: number) { return n === 0 || isOdd(n - 1); }\nfunction isOdd(n: number) { return n !== 0 && isEven(n - 1); }",
  "function first(): number { return second(); }\nfunction second() { return 1; }",
  "function outer() { function isEven(n: number): boolean { return n === 0 || isOdd(n - 1); } function isOdd(n: number) { return n !== 0 && isEven(n - 1); } return isEven; }",
];

const inferredReturns = [
  "function isString(value: unknown): value is string { return typeof value === 'string'; }",
  "function assertString(value: unknown): asserts value is string { if (typeof value !== 'string') throw Error(); }",
  "function fail(): never { throw new Error(); }",
  "const fail = (): never => { throw new Error(); };",
  "function count() { return 1; }",
  "const count = function () { return 1; };",
  "const count = () => 1;",
  "const count: () => number = () => 1;",
  "const count = () => 1 satisfies number;",
  "declare function count(): number;",
  "function count(value: string): string; function count(value: number): number; function count(value: string | number) { return value; }",
  "abstract class Counter { abstract count(): number; }",
  "interface Counter { count(): number; }",
  "type Counter = () => number;",
  "class Counter { constructor() {} }",
  "function fact(n: number): number { return n <= 1 ? 1 : n * fact(n - 1); }",
  "const fact = (n: number): number => (n <= 1 ? 1 : n * fact(n - 1));",
  "const walk = Effect.fn('walk')(function* (n: number): Effect.fn.Return<number> { if (n <= 0) return 0; return 1 + (yield* walk(n - 1)); });",
  "class Walker { walk(n: number): number { return n <= 0 ? 0 : 1 + this.walk(n - 1); } }",
  "class Walker { static walk(n: number): number { return n <= 0 ? 0 : 1 + Walker.walk(n - 1); } }",
  "const Node = Schema.Struct({ children: Schema.Array(Schema.suspend((): Schema.Codec<Node> => Node)) });",
  "class Category extends Schema.Class<Category>('Category')({ children: Schema.Array(Schema.suspend((): Schema.Codec<Category> => Category)) }) {}",
  "const Node = z.object({ children: z.array(z.lazy((): z.ZodType<Node> => Node)) });",
  "export function isEven(n: number): Effect.Effect<boolean> { return n === 0 ? Effect.succeed(true) : Effect.suspend(() => isOdd(n - 1)); }\nexport function isOdd(n: number): Effect.Effect<boolean> { return n === 0 ? Effect.succeed(false) : Effect.suspend(() => isEven(n - 1)); }",
  "function isEven(n: number): boolean { return n === 0 || isOdd(n - 1); }\nfunction isOdd(n: number): boolean { return n !== 0 && isEven(n - 1); }",
  "const isEven = (n: number): boolean => n === 0 || isOdd(n - 1);\nconst isOdd = (n: number): boolean => n !== 0 && isEven(n - 1);",
  "const a = Effect.fn('a')(function* (n: number): Effect.fn.Return<number> { return yield* b(n); });\nconst b = (n: number): Effect.Effect<number> => (n <= 0 ? Effect.succeed(0) : c(n - 1));\nfunction c(n: number): Effect.Effect<number> { return Effect.suspend(() => a(n)); }",
];

test("Check reports return annotations except signatures, recursive implementations and lazy thunks", () => {
  const files = Object.fromEntries([
    ...explicitReturns.map((code, index) => [`bad/${index}.ts`, code]),
    ...inferredReturns.map((code, index) => [`good/${index}.ts`, code]),
    ["nested.ts", "function outer(): number { const inner = (): number => 1; return inner(); }"],
  ]);
  const findings = checkFiles("noExplicitReturnTypes", files);
  expect(findings.map(({ file }) => file).sort()).toEqual([
    ...explicitReturns.map((_, index) => `bad/${index}.ts`),
    "nested.ts", "nested.ts",
  ].sort());
});

const adjacentStatements = [
  [
    "function count() {\n  work();\n  return 1;\n}",
    "function count() {\n  work();\n\n  return 1;\n}",
  ],
  [
    "function count() { work(); return 1; }",
    "function count() { work();\n\nreturn 1; }",
  ],
  [
    "const value = {\n  count: 1,\n};\nwork();",
    "const value = {\n  count: 1,\n};\n\nwork();",
  ],
  [
    "work();\nconst value = {\n  count: 1,\n};",
    "work();\n\nconst value = {\n  count: 1,\n};",
  ],
  [
    "class Counter { static {\n  work();\n  if (enabled) {\n    work();\n  }\n} }",
    "class Counter { static {\n  work();\n\n  if (enabled) {\n    work();\n  }\n} }",
  ],
  [
    "function count() { switch (value) { case 1: work(); return 1; default: return 0; } }",
    "function count() { switch (value) { case 1: work();\n\nreturn 1; default: return 0; } }",
  ],
  [
    "function count() {\r\n\twork();\r\n\treturn 1;\r\n}",
    "function count() {\r\n\twork();\r\n\r\n\treturn 1;\r\n}",
  ],
  [
    "function count() {\n  work();\n  // keep with return\n  return 1;\n}",
    "function count() {\n  work();\n\n  // keep with return\n  return 1;\n}",
  ],
  [
    "work(); // trailing\n// leading\nnext();",
    "work(); // trailing\n\n// leading\nnext();",
  ],
  [
    "function count() { work(); /* keep */ return 1; }",
    "function count() { work(); /* keep */\n\nreturn 1; }",
  ],
  [
    "import {\n  value,\n} from 'source';\nwork();",
    "import {\n  value,\n} from 'source';\n\nwork();",
  ],
  [
    "import value = require('source');\nconst result = {\n  value,\n};",
    "import value = require('source');\n\nconst result = {\n  value,\n};",
  ],
  [
    "const value = {\n  count: 1,\n};\nimport other from 'source';",
    "const value = {\n  count: 1,\n};\n\nimport other from 'source';",
  ],
];

const spacedStatements = [
  "function count() { return 1; }",
  "work();\n\nwork();",
  "function count() {\n  work();\n\n  return 1;\n}",
  "work(); // trailing\n\n// leading\nnext();",
  "if (enabled) { work(); } else { work(); }",
];

const replayStatements = [
  'record.addCustomEvent("single-hidden", true);',
  'vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");',
  'document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));',
  'globalThis.dispatchEvent(new Event("beforeunload"));',
  "await expect.poll(() => uploads.length).toBe(1);",
  "await vi.advanceTimersByTimeAsync(30_000);",
  'expect(requests).toHaveLength(1);\nexpect(uploads[0]?.text).toContain("single-hidden");',
];

const replayCode = `async function run() {\n${replayStatements.join("\n")}\n}`;
const replayExpected = `async function run() {\n${replayStatements.join("\n\n")}\n}`;

const namespaceCode =
  "namespace Counter {\n  work();\n  const value = {\n    count: 1,\n  };\n}";

const compactGroups = [
  "const x = 1;\nlet y = 2;",
  "function run() {\nusing x = resource();\nusing y = resource();\n}",
  "export const x = 1;\nexport const y = 2;",
  "const x = 1;\n\nconst y = 2;",
  "const x = 'await';\nconst y = 2;",
  "expect(x).toBe(1);\nexpect(y).not.toBe(2);",
  "target.type = 'text';\ntarget.value = 'hello';",
  "target.style.color = 'red';\ntarget.style.opacity = '1';",
  "this.x = 1;\nthis.y = 2;",
  "target['type'] = 'text';\ntarget['value'] = 'hello';",
  "import {\n  x,\n} from 'x';\nimport y from 'y';",
  "import x = require('x');\nimport y = require('y');",
  "function run(x: string): void;\nfunction run(x: number): void;\nfunction run(x: string | number) {\n  work();\n}",
  "export function run(x: string): void;\nexport function run(x: number): void;\nexport function run(x: string | number) {\n  work();\n}",
  "function run(x: string): Promise<void>;\nasync function run(x: string) {\n  await work();\n}",
];

const separatedGroups = [
  ["work();", "work();"],
  ["tracker.start();", "tracker.stop();"],
  ["vi.stubGlobal('x', 1);", "vi.stubGlobal('y', 2);"],
  ["const x = 1;", "work(x);"],
  ["work();", "expect(x).toBe(1);"],
  ["expect(x).toBe(1);", "await expect.poll(read).toBe(2);"],
  ["expect.poll(read).toBe(1);", "expect.poll(read).toBe(2);"],
  ["expect(x).resolves.toBe(1);", "expect(y).rejects.toBe(2);"],
  ["expect.assertions(1);", "expect(x).toBe(1);"],
  ["await work();", "await work();"],
  ["const x = await work();", "const y = 1;"],
  ["const x = (await work()) ?? 0;", "const y = 1;"],
  ["target.x = await work();", "target.y = 1;"],
  ["expect(await work()).toBe(1);", "expect(y).toBe(2);"],
  ["target.type = 'text';", "other.value = 'hello';"],
  ["target.style.color = 'red';", "target.value = 'hello';"],
  ["target = create();", "target.type = 'text';"],
  ["getTarget().x = 1;", "getTarget().y = 2;"],
  ["targets[first].x = 1;", "targets[second].y = 2;"],
  ["const x = {\n  value: 1,\n};", "const y = 2;"],
  ["expect(x).toEqual({\n  value: 1,\n});", "expect(y).toBe(2);"],
  ["function first(x: string): void;", "function second(x: string): void;"],
];

const separatedCodes = separatedGroups.map(
  ([previous, next]) => `${previous}\n${next}`,
);


test("Check fixes Baseline padding cases twice within the CLI timeout", () => {
  const edits = [
    ...adjacentStatements,
    ...separatedCodes.map((code, index) => [code, separatedGroups[index].join("\n\n")]),
    [replayCode, replayExpected],
    [namespaceCode, namespaceCode.replace("work();\n", "work();\n\n")],
    ["const x = 1; const y = 2;", "const x = 1;\n\nconst y = 2;"],
    ['work("🙂"); finish();', 'work("🙂");\n\nfinish();'],
    ["async function run() {\nawait using x = resource();\nawait using y = resource();\n}",
      "async function run() {\nawait using x = resource();\n\nawait using y = resource();\n}"],
  ];
  const svelte = "<script lang=\"ts\">\n  work();\n  finish();\n</script>\n<div>x</div>\n";
  const cases = [...edits, ...[...spacedStatements, ...compactGroups].map((code) => [code, code])];
  const project = fixture({
    "landmines.config.js": 'export default { presets: [], rules: { paddingBetweenStatements: "error" } };',
    "panel.svelte": svelte,
    ...Object.fromEntries(cases.map(([code], index) => [`case-${index}.ts`, code])),
  });
  try {
    const before = project.check();
    expect(before.code, before.stderr).toBe(1);
    const files = new Set(JSON.parse(before.stdout).findings.map(({ file }: { file: string }) => file));
    expect(files).toEqual(new Set([...edits.map((_, index) => `case-${index}.ts`), "panel.svelte"]));
    for (let pass = 0; pass < 2; pass++) {
      const result = project.check({ args: ["--json", "--fix"] });
      expect(result.code, result.stderr || result.stdout).toBe(0);
      expect(JSON.parse(result.stdout).findings).toEqual([]);
      expect(readFileSync(join(project.root, "panel.svelte"), "utf8")).toBe(svelte.replace("work();\n", "work();\n\n"));
      for (const [index, [, expected]] of cases.entries()) {
        expect(readFileSync(join(project.root, `case-${index}.ts`), "utf8"), `case ${index}`).toBe(expected);
      }
    }
  } finally {
    project.cleanup();
  }
}, 32_000);

const functional = [
  "#!/usr/bin/env bun\nexport const count = 1;",
  "// oxlint-disable-next-line no-console\nconsole.log('ready');",
  "/* eslint-disable no-console */\nconsole.log('ready');\n/* eslint-enable no-console */",
  "// @ts-expect-error -- Invalid wire data\nconst count: number = 'bad';",
  "// @ts-ignore\nconst count: number = 'bad';",
  "// @ts-nocheck\nexport const count = 1;",
  "// prettier-ignore\nexport const count = 1;",
  "// nosemgrep: security.rule -- Input is escaped.\nexport const count = 1;",
  "/* v8 ignore next */\nexport const count = 1;",
  "/* c8 ignore start */\nexport const count = 1;\n/* c8 ignore stop */",
  "/* istanbul ignore file */\nexport const count = 1;",
  "export const count = /* @__PURE__ */ countItems();",
  "export const count = /* #__PURE__ */ countItems();",
  "export const count = /* #__INLINE__ */ countItems();",
  "/* @__NO_SIDE_EFFECTS__ */\nexport function count() { return 1; }",
  "import(/* webpackChunkName: 'sdk' */ './sdk');",
  "import(/* @vite-ignore */ path);",
  "// \u0040vitest-environment node\nexport const count = 1;",
  "/**\n * \u0040vitest-environment jsdom\n */\nexport const count = 1;",
  '// \u0040vitest-environment-options { "url": "https://example.test/" }\nexport const count = 1;',
  "/**\n * \u0040jest-environment jsdom\n */\nexport const count = 1;",
  '/**\n * \u0040jest-environment-options { "url": "https://example.test/" }\n */\nexport const count = 1;',
  '/**\n * \u0040vitest-environment custom-environment\n * \u0040vitest-environment-options { "name": "preview" }\n */\nexport const count = 1;',
  "// @boundaries-ignore k6 runtime module\nimport { check } from 'k6';",
  "/// <reference types='node' />\nexport const count = 1;",
  "/* @jsxImportSource react */\nexport const view = <div />;",
  "// SPDX-License-Identifier: MIT\nexport const count = 1;",
  "/**\n * @license MIT\n * Copyright 2026 Example\n */\nexport const count = 1;",
  "/*! @license MIT */\nexport const count = 1;",
  "/*\n * Copyright 2026 Example\n * SPDX-License-Identifier: MIT\n */\nexport const count = 1;",
  "export const count = 1;\n//# sourceMappingURL=sdk.js.map",
  "// WARNING: Retrying this operation charges the customer twice.\ncharge();",
  "const comment = '// ordinary comment';\nconst url = 'https://example.com';",
];

const forbidden = [
  "// Count the items\nexport const count = 1;",
  "/* Count the items */\nexport const count = 1;",
  "/** Count the items. */\nexport const count = 1;",
  "/*\n * Why this implementation exists.\n * More rationale.\n */\nexport const count = 1;",
  "// TODO: remove later\nexport const count = 1;",
  "// WARNING:\nexport const count = 1;",
  "// warning: retrying charges twice\ncharge();",
  "/* WARNING: Retrying charges twice. */\ncharge();",
  "/* WARNING: Retrying\ncharges twice. */\ncharge();",
  "// WARNING: Retrying charges twice.\n// More rationale\ncharge();",
  "// This mentions @ts-ignore but is prose.\nexport const count = 1;",
  "// prettier-ignore-this-explanation\nexport const count = 1;",
  "// webpack is the bundler\nexport const count = 1;",
  "// This mentions \u0040vitest-environment but is prose.\nexport const count = 1;",
  "// \u0040vitest-environment\nexport const count = 1;",
  "// \u0040jest-environment-options\nexport const count = 1;",
  "// \u0040vitest-environment-notes are ordinary prose.\nexport const count = 1;",
  "// \u0040jest-environment-options-extra are ordinary prose.\nexport const count = 1;",
  "// SAFETY: the caller validated the payload.\nexport const value = input as Payload;",
  "export const view = <div>{/* Explain the view */}</div>;",
];


test('preserves exported public API documentation: %s', () => {
  const cases = [
      "/** Counts items. */\nexport function count() { return 1; }",
      "/** Counts items. */\n// oxlint-disable-next-line no-unused-vars\nexport function count() { return 1; }",
      "/** Counts items. */\n/* eslint-disable no-unused-vars */\n// prettier-ignore\nexport function count() { return 1; }",
      "/** Counts items. */\nexport const count = () => 1;",
      "/** Counts items. */\nfunction count() { return 1; }\nexport { count };",
      "/** Counts items. */\nconst count = () => 1;\nexport { count as total };",
      "/** Counts items. */\nfunction count() { return 1; }\nexport default count;",
      "/** Counts items. */\nexport default function count() { return 1; }",
      "/** Options. */\nexport interface Options { /** Retry limit. */ retries: number; }",
      "export type Options = { /** Retry limit. */ retries: number; };",
      "interface Options { /** @deprecated Use attempts. */ retries: number; }\nexport function count(options: Options) { return options.retries; }",
      "interface Result { /** Number of items. */ count: number; }\nexport function count(): Result { return { count: 1 }; }",
      "interface Options { /** Retry limit. */ retries: number; }\ntype Settings = Options;\nexport const count = (options: Settings) => options.retries;",
      "interface Options { /** Retry limit. */ retries: number; }\nexport interface Settings { options: Options; }",
      "export const options = { /** Retry limit. */ retries: 1 };",
      "export class Counter { /** Counts items. */ count() { return 1; } }",
      "export enum Mode { /** Enables capture. */ Capture }",
      "/** Options. */\ninterface Options { /** Retry limit. */ retries: number; }\nexport type { Options };",
      "/**\n * Counts items.\n * @param items Items to count.\n * @returns Number of items.\n */\nexport function count(items: string[]) { return items.length; }",
      "/** Counts items. */\n@Component({ tag: 'ui-counter' })\nexport class Counter {}",
      "/** Counts items. */\nexport @Component({ tag: 'ui-counter' }) class Counter {}",
      "/** Counts items. */\n@Component({ tag: 'ui-counter' })\n@Injectable()\nexport default class Counter {}",
      "/** Counts items. */\n@Component({ tag: 'ui-counter' })\n// oxlint-disable-next-line no-unused-vars\nexport class Counter {}",
      "/** Counts items. */\n@Component({ tag: 'ui-counter' })\nclass Counter {}\nexport { Counter };",
      "export class Counter { /** Retry limit. */ @Prop() retries = 1; }",
      "export class Counter { /** Fires on change. */ @Event() changed!: EventEmitter<number>; }",
      "export class Counter { /** Counts items. */ @Method() async count() { return 1; } }",
      "@Component({ tag: 'ui-counter' })\n/** Counts items. */\nexport class Counter {}",
    ];
  const path = "packages/public/sdk/src/subject.tsx";
  const files = Object.fromEntries(cases.map((code, index) => {
    const separator = path.lastIndexOf("/");
    return [path.slice(0, separator + 1) + index + "/" + path.slice(separator + 1), code];
  }));
  const findings = checkFiles("noComments", files, { publicApi: ["/packages/public/"] });
  expect([...new Set(findings.map(({ file }) => file))].sort()).toEqual([]);
});

test('rejects internal documentation in public packages: %s', () => {
  const cases = [
      "/** Internal helper. */\nfunction count() { return 1; }",
      "/** Internal options. */\ninterface Options { retries: number; }",
      "export function count() { /** Internal step. */ const value = 1; return value; }",
      "export function count() { interface Local { /** Internal field. */ value: number; } return 1; }",
      "interface Local { /** Internal field. */ value: number; }\nexport function count() { const local: Local = { value: 1 }; return local.value; }",
      "interface Local { /** Internal field. */ value: number; }\nexport const count = () => ({ value: 1 } as Local);",
      "interface Options { /** Internal field. */ value: number; }\nexport function count<Options>(options: Options) { return options; }",
      "/** Counts items. */\nconst internal = 1;\nexport function count() { return internal; }",
      "export class Counter { /** Internal method. */ private count() { return 1; } }",
      "export class Counter { /** Internal field. */ #count = 1; }",
      "/** @internal Implementation detail. */\nexport const count = 1;",
      "// Counts items.\nexport function count() { return 1; }",
      "/* Counts items. */\nexport function count() { return 1; }",
      "/** Orphaned documentation. */",
      "/** Internal component. */\n@Component({ tag: 'ui-counter' })\nclass Counter {}",
      "// Counts items.\n@Component({ tag: 'ui-counter' })\nexport class Counter {}",
      "export class Counter { /** Internal field. */ @State() private count = 1; }",
    ];
  const path = "packages/public/sdk/src/subject.tsx";
  const files = Object.fromEntries(cases.map((code, index) => {
    const separator = path.lastIndexOf("/");
    return [path.slice(0, separator + 1) + index + "/" + path.slice(separator + 1), code];
  }));
  const findings = checkFiles("noComments", files, { publicApi: ["/packages/public/"] });
  expect([...new Set(findings.map(({ file }) => file))].sort()).toEqual(Object.keys(files).sort());
});

test('preserves ambient public contracts: %s', () => {
  const cases = [
      "/** SDK environment. */\ninterface ImportMetaEnv { /** Enables tracing. */ readonly VITE_TRACING?: string; }",
      "export {};\ndeclare global { /** SDK environment. */ interface ImportMetaEnv { /** Enables tracing. */ readonly VITE_TRACING?: string; } }",
    ];
  const path = "packages/public/sdk/src/environment.d.ts";
  const files = Object.fromEntries(cases.map((code, index) => {
    const separator = path.lastIndexOf("/");
    return [path.slice(0, separator + 1) + index + "/" + path.slice(separator + 1), code];
  }));
  const findings = checkFiles("noComments", files, { publicApi: ["/packages/public/"] });
  expect([...new Set(findings.map(({ file }) => file))].sort()).toEqual([]);
});

test('treats every file as public API without publicApi: %s', () => {
  const cases = [
      "/** Counts items. */\nexport function count() { return 1; }",
      "/** Options. */\nexport interface Options { /** Retry limit. */ retries: number; }",
    ];
  const path = "src/count.ts";
  const files = Object.fromEntries(cases.map((code, index) => {
    const separator = path.lastIndexOf("/");
    return [path.slice(0, separator + 1) + index + "/" + path.slice(separator + 1), code];
  }));
  const findings = checkFiles("noComments", files, {});
  expect([...new Set(findings.map(({ file }) => file))].sort()).toEqual([]);
});

test('rejects exported documentation outside publicApi: %s', () => {
  const cases = ["/** Counts items. */\nexport function count() { return 1; }"];
  const path = "src/internal/count.ts";
  const files = Object.fromEntries(cases.map((code, index) => {
    const separator = path.lastIndexOf("/");
    return [path.slice(0, separator + 1) + index + "/" + path.slice(separator + 1), code];
  }));
  const findings = checkFiles("noComments", files, { publicApi: ["/packages/public/"] });
  expect([...new Set(findings.map(({ file }) => file))].sort()).toEqual(Object.keys(files).sort());
});

test('preserves allowed comment prefixes: %s', () => {
  const cases = [
      "// WARNING: Retrying this operation charges the customer twice.\ncharge();",
      "// SAFETY: the caller validated the payload.\nexport const value = input as Payload;",
      "export const value =\n  // SAFETY: the caller validated the payload.\n  input as Payload;",
    ];
  const path = "src/input.tsx";
  const files = Object.fromEntries(cases.map((code, index) => {
    const separator = path.lastIndexOf("/");
    return [path.slice(0, separator + 1) + index + "/" + path.slice(separator + 1), code];
  }));
  const findings = checkFiles("noComments", files, { allow: ["WARNING", "SAFETY"] });
  expect([...new Set(findings.map(({ file }) => file))].sort()).toEqual([]);
});

test('rejects comments outside allowed prefixes: %s', () => {
  const cases = [
      "// SAFETY:\nexport const value = input as Payload;",
      "// safety: the caller validated the payload.\nexport const value = input as Payload;",
      "/* SAFETY: the caller validated the payload. */\nexport const value = input as Payload;",
      "/* SAFETY: the caller validated\nthe payload. */\nexport const value = input as Payload;",
      "// SAFETY: the caller validated the payload.\n// More rationale\nexport const value = input as Payload;",
      "// SAFETYNET: the caller validated the payload.\nexport const value = input as Payload;",
      "// NOTE: the caller validated the payload.\nexport const value = input as Payload;",
    ];
  const path = "src/input.tsx";
  const files = Object.fromEntries(cases.map((code, index) => {
    const separator = path.lastIndexOf("/");
    return [path.slice(0, separator + 1) + index + "/" + path.slice(separator + 1), code];
  }));
  const findings = checkFiles("noComments", files, { allow: ["WARNING", "SAFETY"] });
  expect([...new Set(findings.map(({ file }) => file))].sort()).toEqual(Object.keys(files).sort());
});

test('rejects WARNING: when allow omits it: %s', () => {
  const cases = [
      "// WARNING: Retrying this operation charges the customer twice.\ncharge();",
    ];
  const path = "src/input.tsx";
  const files = Object.fromEntries(cases.map((code, index) => {
    const separator = path.lastIndexOf("/");
    return [path.slice(0, separator + 1) + index + "/" + path.slice(separator + 1), code];
  }));
  const findings = checkFiles("noComments", files, { allow: ["SAFETY"] });
  expect([...new Set(findings.map(({ file }) => file))].sort()).toEqual(Object.keys(files).sort());
});

test('allows SAFETY: when allow lists only it: %s', () => {
  const cases = [
      "// SAFETY: the caller validated the payload.\nexport const value = input as Payload;",
    ];
  const path = "src/input.tsx";
  const files = Object.fromEntries(cases.map((code, index) => {
    const separator = path.lastIndexOf("/");
    return [path.slice(0, separator + 1) + index + "/" + path.slice(separator + 1), code];
  }));
  const findings = checkFiles("noComments", files, { allow: ["SAFETY"] });
  expect([...new Set(findings.map(({ file }) => file))].sort()).toEqual([]);
});

test('preserves public heritage contract documentation: %s', () => {
  const cases = [
      "/** Base options. */\ninterface Base { /** @deprecated Use attempts. */ retries: number; }\nexport interface Options extends Base {}",
      "interface Middle extends Base {}\n/** Base options. */\ninterface Base { /** Retry limit. */ retries: number; }\nexport interface Options extends Middle {}",
      "/** Values accepted by the contract. */\ninterface Base<T> { /** Current value. */ value: T; }\nexport interface Options extends Base<string> {}",
      "/** Base options. */\ntype Base = { /** Retry limit. */ retries: number; };\nexport interface Options extends Base {}",
      "interface Left { /** Left value. */ left: number; }\ninterface Right { /** Right value. */ right: number; }\nexport interface Options extends Left, Right {}",
      "/** Counter contract. */\ninterface Contract { /** Current count. */ count: number; }\nexport class Counter implements Contract { count = 0; }",
      "/** Generic value contract. */\ninterface Contract<T> { /** Current value. */ value: T; }\nexport class Value implements Contract<string> { value = ''; }",
      "/** Counter contract. */\ntype Contract = { /** Current count. */ count: number; };\nclass Counter implements Contract { count = 0; }\nexport { Counter };",
    ];
  const path = "packages/public/sdk/src/subject.tsx";
  const files = Object.fromEntries(cases.map((code, index) => {
    const separator = path.lastIndexOf("/");
    return [path.slice(0, separator + 1) + index + "/" + path.slice(separator + 1), code];
  }));
  const findings = checkFiles("noComments", files, { publicApi: ["/packages/public/"] });
  expect([...new Set(findings.map(({ file }) => file))].sort()).toEqual([]);
});

test('keeps internal contracts outside public heritage: %s', () => {
  const cases = [
      "interface Base { /** Internal value. */ value: number; }\ninterface Internal extends Base {}\nexport const value = 1;",
      "interface Base { /** Internal value. */ value: number; }\nexport function create() { class Internal implements Base { value = 1; } return new Internal().value; }",
      "interface Base { /** Unused outer value. */ value: number; }\nexport interface Options<Base> { value: Base; }",
      "interface Base { /** Internal value. */ value: number; }\nexport class Value { private value: Base = { value: 1 }; }",
      "interface Base { /** Unused outer value. */ value: number; }\nexport class Value<Base> { value: Base; constructor(value: Base) { this.value = value; } }",
    ];
  const path = "packages/public/sdk/src/subject.tsx";
  const files = Object.fromEntries(cases.map((code, index) => {
    const separator = path.lastIndexOf("/");
    return [path.slice(0, separator + 1) + index + "/" + path.slice(separator + 1), code];
  }));
  const findings = checkFiles("noComments", files, { publicApi: ["/packages/public/"] });
  expect([...new Set(findings.map(({ file }) => file))].sort()).toEqual(Object.keys(files).sort());
});

test('does not expose heritage outside publicApi: %s', () => {
  const cases = [
      "/** Base options. */\ninterface Base { /** @deprecated Use attempts. */ retries: number; }\nexport interface Options extends Base {}",
      "/** Counter contract. */\ninterface Contract { /** Current count. */ count: number; }\nexport class Counter implements Contract { count = 0; }",
    ];
  const path = "packages/internal/sdk/src/subject.tsx";
  const files = Object.fromEntries(cases.map((code, index) => {
    const separator = path.lastIndexOf("/");
    return [path.slice(0, separator + 1) + index + "/" + path.slice(separator + 1), code];
  }));
  const findings = checkFiles("noComments", files, { publicApi: ["/packages/public/"] });
  expect([...new Set(findings.map(({ file }) => file))].sort()).toEqual(Object.keys(files).sort());
});

test("Check keeps functional comments and reports ordinary prose", () => {
  const files = Object.fromEntries([
    ...functional.map((code, index) => [`good/${index}.tsx`, code]),
    ...forbidden.map((code, index) => [`bad/${index}.tsx`, code]),
  ]);
  const findings = checkFiles("noComments", files, { publicApi: ["/packages/public/"] });
  expect([...new Set(findings.map(({ file }) => file))].sort()).toEqual(
    forbidden.map((_, index) => `bad/${index}.tsx`).sort(),
  );
});

const validFileNames = [
  "src/recovery/admission.ts",
  "src/recovery/admission.test.ts",
  "src/recovery/admission.browser.test.tsx",
  "src/recovery/admission.fixture.ts",
  "src/recovery/admission.fixture.tsx",
  "src/recovery/admission.test-utils.ts",
  "src/routes/-session.fixture.tsx",
  "src/fixtures/population.ts",
  "src/fixture-rows.ts",
  "src/table-helpers.ts",
  "test/recovery/admission.test.ts",
  "test/e2e/sign-in.e2e.ts",
];
const invalidFileNames = [
  ["src/admission.spec.ts", "<subject>.test.ts"],
  ["src/admission.tests.tsx", "<subject>.test.ts"],
  ["src/admission-fixture.ts", "<subject>.fixture.ts"],
  ["src/admission-fixtures.ts", "<subject>.fixture.ts"],
  ["src/admission.fixtures.ts", "<subject>.fixture.ts"],
  ["src/fixtures.ts", "<subject>.fixture.ts"],
  ["src/routes/-fixture.ts", "<subject>.fixture.ts"],
  ["src/admission.test-helper.ts", "<subject>.test-utils.ts"],
  ["src/admission.helper.ts", "<subject>.test-utils.ts"],
  ["src/admission.mock.tsx", "<subject>.test-utils.ts"],
  ["src/admission.harness.ts", "<subject>.test-utils.ts"],
  ["src/tests/admission.test.ts", "not tests"],
  ["src/__tests__/admission.test.ts", "not __tests__"],
];

test("Check enforces Baseline names and respects the owning package", () => {
  const files = Object.fromEntries([
    ...validFileNames.map((file) => [file, "export {};"]),
    ...invalidFileNames.map(([file]) => [file, "export {};"]),
    ["tests/package/package.json", "{}"],
    ["tests/package/src/policy.ts", "export {};"],
  ]);
  const findings = checkFiles("testFileNames", files);
  expect(findings.map(({ file }) => file).sort()).toEqual(invalidFileNames.map(([file]) => file).sort());
  for (const [file, message] of invalidFileNames) {
    expect(findings.find((finding) => finding.file === file)?.message).toContain(message);
  }
});

test("Check and both fix passes honor named Biome suppressions", () => {
  const code = [
    "// biome-ignore lint/plugin/noExplicitReturnTypes: explicit interface contract",
    "function count(): number { return 1; }",
    "// biome-ignore lint/plugin/paddingBetweenStatements: keep with declaration",
    "work();",
    "finish();",
  ].join("\n");
  const project = fixture({
    "landmines.config.js": 'export default { presets: [], rules: { noComments: "error", noExplicitReturnTypes: "error", paddingBetweenStatements: "error" } };',
    "input.ts": code,
  });
  try {
    const before = project.check();
    expect(before.code, before.stderr).toBe(1);
    expect(JSON.parse(before.stdout).findings).toEqual([
      expect.objectContaining({ rule: "paddingBetweenStatements", line: 5, column: 1 }),
    ]);
    for (let pass = 0; pass < 2; pass++) {
      const result = project.check({ args: ["--json", "--fix"] });
      expect(result.code, result.stderr || result.stdout).toBe(0);
      expect(readFileSync(join(project.root, "input.ts"), "utf8")).toBe(code.replace("work();\n", "work();\n\n"));
    }
  } finally {
    project.cleanup();
  }
});

test("Check treats file size allowlists as ceilings and reports stale entries", () => {
  const lines = (count: number) => "work();\n".repeat(count);
  const files = {
    "at-limit.ts": lines(500),
    "long.ts": lines(501),
    "allowlisted.ts": lines(510),
    "grew.ts": lines(503),
    "stale.ts": lines(500),
    "src/case.fixture.ts": lines(501),
    "src/case.d.ts": "declare const value: number;\n" + "\n".repeat(500),
    "src/generated/case.ts": lines(501),
    "test/case.ts": lines(501),
    "src/schema.ts": "// @generated\n" + lines(500),
    "src/header.ts": "\n".repeat(5) + "// DO NOT EDIT\n" + lines(495),
  };
  const findings = checkFiles("maxFileLines", files, {
    allow: { "allowlisted.ts": 520, "grew.ts": 502, "stale.ts": 530 },
  });
  expect(findings.map(({ file, message }) => [file, message])).toEqual([
    ["grew.ts", "This file grew to 503 lines; its allowlist entry grew.ts permits 502. Split the file instead of raising the entry."],
    ["long.ts", "This file has 501 lines (limit 500). Split it by responsibility."],
    ["src/header.ts", "This file has 501 lines (limit 500). Split it by responsibility."],
    ["stale.ts", "This file has 500 lines, within the 500 limit; remove its max-file-lines allowlist entry stale.ts."],
  ]);
});

test("Check enforces exact inline hex allowlist counts", () => {
  const code = 'export const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");';
  const findings = checkFiles("noInlineHexEncoding", {
    "matches/hex.ts": code,
    "grew/hex.ts": `${code}\n${code.replace("toHex", "toHexAgain")}`,
    "stale/hex.ts": code,
    "other/hex.ts": code,
  }, { allow: {
    "matches/hex.ts": 1,
    "grew/hex.ts": 1,
    "stale/hex.ts": 2,
    "other/ex.ts": 1,
  } });
  expect(findings.map(({ file }) => file)).toEqual(["grew/hex.ts", "grew/hex.ts", "other/hex.ts", "stale/hex.ts"]);
  expect(findings.at(-1)?.message).toContain("This file now has 1 inline hex encodings");
  expect(findings.at(-1)?.message).toContain("landmines.config.js");
});
