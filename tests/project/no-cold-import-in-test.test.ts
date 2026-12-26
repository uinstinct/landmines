// Cases from @interfere/landmines 0.5.0. See LICENSE.
import { expect, test } from "vitest";
import { checkCases, checkRule } from "./fixtures.js";

const modules = {
  "report.ts": "export function build() {\n  return { rows: [] };\n}\n",
  "chart.ts": "export const chart = 1;\n",
  "worker.ts":
    'export default {\n  async fetch(request: Request) {\n    const { pathname } = new URL(request.url);\n\n    if (pathname === "/report") {\n      const { build } = await import("./report");\n\n      return Response.json(build());\n    }\n\n    return new Response("ok");\n  },\n  ping() {\n    return "pong";\n  },\n} satisfies ExportedHandler;\n',
  "lazy.ts":
    'async function inner() {\n  return import("./chart.ts");\n}\n\nexport async function load() {\n  return import("./report");\n}\n\nexport const draw = () => inner();\n\nexport const handlers = {\n  report: async () => import(`./report`),\n};\n\nexport function missing() {\n  return import("./missing");\n}\n',
  "eager.ts":
    'import { build } from "./report";\n\nexport default {\n  async fetch() {\n    const { build: lazy } = await import("./report");\n\n    return lazy === build;\n  },\n};\n',
};

const request = 'new Request("https://example.test/report")';

test("reports a cold dynamic import only a test reaches", () => {
  const cases = [
    'test("x", async () => { await import("./instrumentation.js"); });',
    'test.each([1])("x", async () => { await Promise.all([1].map(async () => import("./server.js"))); });',
    'it("x", async () => { await import(`./client.js`); });',
    'async function load() { vi.resetModules(); return import("./instrumentation.js"); } test("x", async () => { await load(); });',
    'const load = async () => import("./instrumentation.js"); test("x", async () => { await load(); });',
    'async function boot() { return import("./a.js"); } async function load() { return boot(); } test("x", async () => { await load(); });',
    'test("x", async () => { await load(); }); async function load() { return import("./a.js"); }',
    'describe("d", () => { test("x", async () => { await import("./a.js"); }); });',
    'describe("a", () => { const load = () => import("./a.js"); beforeAll(() => load()); test("x", async () => { await load(); }); }); describe("b", () => { const load = () => import("./b.js"); test("y", async () => { await load(); }); });',
    'const load = () => import("./a.js"); describe("a", () => { test("x", async () => { await load(); }); }); describe("b", () => { beforeAll(load); test("y", async () => { await load(); }); });',
    'describe("a", () => { test("x", async () => { await import("./a.js"); }); }); describe("b", () => { beforeAll(async () => { await warm(); }); }); async function warm() { return import("./a.js"); }',
    'async function body() { await import("./a.js"); } it("case", body);',
    'import { it as check } from "vitest"; check("x", async () => { await import("./a.js"); });',
    'import * as vitest from "vitest"; vitest.test("x", async () => { await import("./a.js"); });',
    'import "./a.ts"; test("x", async () => { await import("./a.js"); });',
    'vi.unmock(import("./a.js")); test("x", async () => { await import("./a.js"); });',
    'import { vi as mocks } from "vitest"; mocks.mock(import("./a.js"), () => ({})); test("x", async () => { await import("./a.js"); });',
  ];
  checkCases("noColdImportInTest", cases, "fixture.test.js", [
    "Only a test reaches this dynamic import",
  ]);
});

test("reports the first cold import a hook makes directly, under its own message", () => {
  const cases = [
    'beforeAll(async () => { await import("./instrumentation.js"); }); test("x", async () => { await import("./instrumentation.js"); });',
    'describe("d", () => { beforeAll(async () => { await import("./a.js"); }); test("x", async () => { await import("./a.js"); }); });',
    'test.beforeAll(async () => { await import("./a.js"); }); test("x", async () => { await import("./a.js"); });',
    'beforeEach(async () => { await import("./a.js"); }); test("x", () => { expect(1).toBe(1); });',
    'afterEach(async () => { await import("./a.js"); });',
    'test("x", async () => { onTestFinished(async () => { await import("./a.js"); }); });',
    'describe("a", () => { beforeAll(async () => { await import("./a.js"); }); }); describe("b", () => { test("y", async () => { await import("./a.js"); }); });',
  ];
  checkCases("noColdImportInTest", cases, "fixture.test.js", [
    "This dynamic import runs inside a hook",
  ]);
});

test("allows warm, hook and non-test imports", () => {
  const cases = [
    'await import("./instrumentation.js"); test("x", async () => { await import("./instrumentation.js"); });',
    'import { register } from "./instrumentation.js"; test("x", async () => { await import("./instrumentation.js"); });',
    'import "./instrumentation"; test("x", async () => { await import("./instrumentation.js"); });',
    'async function load() { vi.resetModules(); return import("./a.js"); } beforeAll(async () => { await load(); }); test("x", async () => { await load(); });',
    'async function load() { return import("./a.js"); } await load(); test("x", async () => { await load(); });',
    'test("x", async ({ name }) => { await import(name); });',
    'async function load() { return import("./a.js"); } export const loaded = load;',
    'const load = () => import("./a.js"); beforeAll(load); test("x", async () => { await load(); });',
    'const load = () => import("./a.js"); describe("a", () => { beforeAll(load); test("x", async () => { await load(); }); }); test("y", async () => { await load(); });',
    'async function body() { await import("./a.js"); } describe("d", body); test("x", async () => { await import("./a.js"); });',
    'import "./a"; test("x", async () => { await import("./a.ts"); });',
  ];
  checkCases("noColdImportInTest", cases, "fixture.test.js", []);
});

test("allows a hook name on a non-test object or a locally defined test API in production", () => {
  const cases = [
    'router.beforeEach(async () => { await import("./auth.js"); });',
    'router.afterEach(async () => { await import("./auth.js"); });',
    'router.beforeAll(async () => { await import("./auth.js"); });',
    'api.extend(async () => { await import("./auth.js"); });',
    'function it(name, run) { return run(); } it("x", async () => import("./auth.js"));',
    'const test = (name, run) => run(); test("x", async () => import("./auth.js"));',
  ];
  checkCases("noColdImportInTest", cases, "src/router.ts", []);
});

test("reports a test API or test support hook", () => {
  const cases = [
    ["src/router.ts", 'test.beforeEach(async () => { await import("./a.js"); });'],
    ["src/page.test.ts", 'base.extend("page", async () => { await import("./a.js"); });'],
    ["e2e/fixtures.ts", 'base.extend("page", async () => { await import("./a.js"); });'],
  ];
  for (const [filename, code] of cases)
    checkCases("noColdImportInTest", [code], filename, ["This dynamic import runs inside a hook"]);
});

test("reports a test call into a local module's cold import", () => {
  const cases = [
    `import worker from "./worker"; test("x", async () => { await worker.fetch(${request}); });`,
    'import { load } from "./lazy"; test("x", async () => { await load(); });',
    'import * as lazy from "./lazy.ts"; test("x", async () => { await lazy.load(); });',
    'import { draw } from "./lazy"; test("x", async () => { await draw(); });',
    'import { handlers } from "./lazy"; test("x", async () => { await handlers.report(); });',
    'import { load } from "./lazy"; async function run() { return load(); } test("x", async () => { await run(); });',
    'import { load } from "./lazy"; import "./chart"; test("x", async () => { await load(); });',
    `import worker from "./worker"; beforeEach(async () => { await worker.fetch(${request}); }); test("x", async () => { await worker.fetch(${request}); });`,
  ];
  checkCases(
    "noColdImportInTest",
    cases,
    "worker.test.js",
    ["This call reaches a dynamic import()"],
    undefined,
    modules,
  );
});

test("allows warmed, eager and unresolved local module calls", () => {
  const cases = [
    `import "./report"; import worker from "./worker"; test("x", async () => { await worker.fetch(${request}); });`,
    'import { build } from "./report.ts"; import { load } from "./lazy"; test("x", async () => { await load(); });',
    `await import("./report"); import worker from "./worker"; test("x", async () => { await worker.fetch(${request}); });`,
    `import worker from "./worker"; beforeAll(async () => { await worker.fetch(${request}); }); test("x", async () => { await worker.fetch(${request}); });`,
    'import { load } from "./lazy"; describe("d", () => { load(); test("x", async () => { await load(); }); });',
    `import worker from "./eager"; test("x", async () => { await worker.fetch(${request}); });`,
    'import worker from "./worker"; test("x", () => { worker.ping(); });',
    'import { missing } from "./lazy"; test("x", async () => { await missing(); });',
    `import worker from "@acme/worker"; test("x", async () => { await worker.fetch(${request}); });`,
    `import worker from "./worker"; await worker.fetch(${request});`,
    `import worker from "./worker"; afterEach(async () => { await worker.fetch(${request}); });`,
  ];
  checkCases("noColdImportInTest", cases, "worker.test.js", [], undefined, modules);
});

test("reports a load that only an erased type import precedes", () => {
  const cases = [
    'import type { Data } from "./a.js"; test("x", async () => { await import("./a.js"); });',
    'import { type Data } from "./a.js"; test("x", async () => { await import("./a.js"); });',
    'import { type Data, type Row } from "./a.js"; test("x", async () => { await import("./a.js"); });',
  ];
  checkCases("noColdImportInTest", cases, "fixture.test.ts", [
    "Only a test reaches this dynamic import",
  ]);
});

test("keeps a type import that also loads a value warm", () => {
  const cases = [
    'import { type Data, load } from "./a.js"; test("x", async () => { await import("./a.js"); });',
    'import "./a.js"; test("x", async () => { await import("./a.js"); });',
  ];
  checkCases("noColdImportInTest", cases, "fixture.test.ts", []);
});

test("reports both a hook and a test import in source order", () => {
  checkCases(
    "noColdImportInTest",
    [
      'beforeAll(async () => { await import("./b.js"); }); test("x", async () => { await import("./a.js"); });',
    ],
    "fixture.test.js",
    ["This dynamic import runs inside a hook", "Only a test reaches this dynamic import"],
  );
});

test("enforces the exact allowance", () => {
  const filename = "fixture.js";
  const options = { allow: { [filename]: 1 } };
  const code = 'test("x", async () => { await import("./a.js"); });';
  expect(checkRule("noColdImportInTest", { [filename]: code }, options)).toEqual([]);
  expect(checkRule("noColdImportInTest", { [filename]: "" }, options)).toEqual([
    expect.objectContaining({
      message: expect.stringContaining("This file now has 0 cold imports"),
    }),
  ]);
});
