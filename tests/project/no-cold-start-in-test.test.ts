// Cases from @interfere/landmines 0.5.0. See LICENSE.
import { expect, test } from "vitest";
import { checkCases, checkRule } from "./fixtures.js";

const modules = {
  "helper.ts":
    'import { execFile } from "node:child_process";\nimport { promisify } from "node:util";\n\nexport async function runTool(args: string[]) {\n  const { stdout } = await promisify(execFile)("node", args);\n\n  return stdout;\n}\n\nexport function sum(a: number, b: number) {\n  return a + b;\n}\n',
  "arrow.ts":
    'import { spawnSync } from "child_process";\n\nfunction boot() {\n  return spawnSync("node");\n}\n\nexport const start = () => boot();\nconst stop = () => 1;\nexport { stop, boot as launch };\n',
  "default.js":
    'import { chromium } from "playwright";\n\nexport default async function open() {\n  return chromium.launch();\n}\n',
  "nested/index.ts":
    'import { start } from "../arrow";\n\nexport function relay() {\n  return start();\n}\n',
  "object.ts":
    'import { build } from "vite";\n\nexport default {\n  async bundle() {\n    await build({});\n  },\n  name: "app",\n} satisfies Record<string, unknown>;\n',
  "broken.ts": "export function start( {",
  "container.ts":
    'import { GenericContainer } from "testcontainers";\n\nexport async function database() {\n  return new GenericContainer("postgres").withExposedPorts(5432).start();\n}\n\nconst cardContainer = { start() { return 1; } };\n\nexport function card() {\n  return cardContainer.start();\n}\n',
};

test("reports cold starts through nested callbacks", () => {
  const cases = [
    ['import { spawn as start } from "node:child_process";', 'start("bun")'],
    ['import * as child from "child_process";', 'child.execFile("bun")'],
    ['import { execa } from "execa";', 'execa("bun")'],
    ['import { $ } from "execa";', "$`bun --version`"],
    ["", 'Bun.spawn(["bun"])'],
    ['import { createVitest } from "vitest/node";', "createVitest({})"],
    ['import { chromium as engine } from "@playwright/test";', "engine.launch()"],
    ['import { Miniflare } from "miniflare";', "new Miniflare({})"],
    ['import { unstable_dev } from "wrangler";', 'unstable_dev("worker.ts")'],
    [
      'import { PostgreSqlContainer } from "@testcontainers/postgresql"; const postgresContainer = new PostgreSqlContainer("postgres").withDatabase("app");',
      "postgresContainer.start()",
    ],
    [
      'import { GenericContainer } from "testcontainers";',
      'new GenericContainer("x").withExposedPorts(1).start()',
    ],
  ];
  checkCases(
    "noColdStartInTest",
    cases.map(
      ([imports, call]) =>
        `${imports} test.each([1])("case", async () => { await Promise.all([1].map(async () => ${call})); });`,
    ),
    "fixture.test.js",
    ["Starting a process, runtime or toolchain build inside a test body"],
  );
});

test("allows hooks, fixtures and shadowed imports", () => {
  const cases = [
    "test.beforeAll(async () => { await chromium.launch(); });",
    "beforeAll(async () => { await chromium.launch(); });",
    'test("x", () => { onTestFinished(async () => { await chromium.launch(); }); });',
    'test("x", () => { beforeEach(async () => { await chromium.launch(); }); });',
    'test("x", () => { const chromium = { launch() {} }; chromium.launch(); });',
    "async function fixture() { return chromium.launch(); }",
    'test("x", () => { onTestFailed(async () => { await chromium.launch(); }); });',
    'test("x", () => { aroundEach(async (run) => { await chromium.launch(); await run(); }); });',
    'function it(name, run) { return run(); } it("x", async () => { await chromium.launch(); });',
    'test("x", () => { const open = () => chromium.launch(); });',
    'import { generateProject } from "./fixtures"; test("x", () => { generateProject(); });',
    'const cardContainer = { start() {} }; test("x", () => { cardContainer.start(); });',
    'import { GenericContainer } from "./containers"; test("x", async () => { await new GenericContainer("x").start(); });',
  ];
  checkCases(
    "noColdStartInTest",
    cases.map((code) => 'import { chromium } from "playwright"; ' + code),
    "fixture.test.js",
    [],
  );
});

test("reports a cold start in a test-scoped fixture", () => {
  const cases = [
    'import { test as base } from "vitest"; const test = base.extend({ status: async ({}, use) => { await use(spawnSync("node").status); } });',
    "test.extend({ browser: async ({}, use) => { await use(await chromium.launch()); } });",
    'import { test as base } from "@playwright/test"; base.extend({ server: [async ({}, use) => { await use(spawnSync("node")); }, { auto: true }] });',
    'test.extend({ server: [async ({}, use) => { await use(spawnSync("node")); }, { scope: "test" }] });',
    'const api = test.extend({}); api.extend({ server: async ({}, use) => { await use(spawnSync("node")); } });',
    'function start() { return spawnSync("node"); } test.extend({ server: async ({}, use) => { await use(start()); } });',
  ];
  checkCases(
    "noColdStartInTest",
    cases.map(
      (code) =>
        'import { spawnSync } from "node:child_process"; import { chromium } from "playwright"; ' +
        code,
    ),
    "fixture.test.js",
    ["Starting a process, runtime or toolchain build in a test-scoped fixture"],
  );
});

test("allows shared fixtures and non-test extends", () => {
  const cases = [
    'test.extend({ server: [async ({}, use) => { await use(spawnSync("node")); }, { scope: "worker" }] });',
    'test.extend({ server: [async ({}, use) => { await use(spawnSync("node")); }, { scope: "file" }] });',
    'test.extend({ server: [async ({}, use) => { await use(spawnSync("node")); }, { scope }] });',
    'test.extend({ server: [async ({}, use) => { await use(spawnSync("node")); }, options] });',
    'test.extend(async ({}, use) => { await use(spawnSync("node")); });',
    'api.extend({ server: async () => spawnSync("node") });',
    'const routes = { server: async () => spawnSync("node") };',
  ];
  checkCases(
    "noColdStartInTest",
    cases.map((code) => 'import { spawnSync } from "node:child_process"; ' + code),
    "fixture.test.js",
    [],
  );
});

test("reports an in-process toolchain build in a test", () => {
  const cases = [
    ['import { build } from "vite";', 'await build({ root: "app" })'],
    ['import { build as bundle } from "esbuild";', "await bundle({})"],
    ['import { buildSync } from "esbuild";', "buildSync({})"],
    ['import * as esbuild from "esbuild";', "await esbuild.build({})"],
    ['import esbuild from "esbuild";', "await esbuild.build({})"],
    ['import { build } from "rolldown";', "await build({})"],
    ['import { build } from "tsdown";', "await build({})"],
    ['import webpack from "webpack";', "webpack({})"],
    ['import { webpack } from "webpack";', "webpack({})"],
  ];
  checkCases(
    "noColdStartInTest",
    cases.map(([imports, call]) => `${imports} test("x", async () => { ${call}; });`),
    "fixture.test.js",
    ["Starting a process, runtime or toolchain build inside a test body"],
  );
});

test("allows builds outside tests and other toolchain calls", () => {
  const cases = [
    'import { build } from "vite"; beforeAll(async () => { await build({}); });',
    'import { build } from "vite"; await build({}); test("x", () => {});',
    'import { createServer } from "vite"; test("x", async () => { await createServer({}); });',
    'import { transform } from "esbuild"; test("x", async () => { await transform(""); });',
    'import { build } from "./build"; test("x", async () => { await build(); });',
    'import { build } from "vite"; test("x", async () => { const build = () => 1; build(); });',
    'import * as vite from "vite"; test("x", async () => { await vite.createServer(); });',
  ];
  checkCases("noColdStartInTest", cases, "fixture.test.js", []);
});

test("reports synchronous process starts in a test", () => {
  const cases = [
    ['import { execSync } from "node:child_process";', 'execSync("ls")'],
    ['import { execFileSync as run } from "child_process";', 'run("git", ["init"])'],
    ['import * as child from "node:child_process";', 'child.execSync("ls")'],
  ];
  checkCases(
    "noColdStartInTest",
    cases.map(([imports, call]) => `${imports} test("x", () => { ${call}; });`),
    "fixture.test.js",
    ["Starting a process, runtime or toolchain build inside a test body"],
  );
});

test("reports a local helper that starts a process", () => {
  const cases = [
    'function start() { return spawnSync("bun"); } test("x", () => { start(); });',
    'const start = () => spawnSync("bun"); test("x", () => { start(); });',
    'const start = function () { spawnSync("bun"); }; test("x", async () => { await start(); });',
    'function boot() { spawnSync("bun"); } function start() { boot(); } test("x", () => { start(); });',
    'test("x", () => { start(); }); function start() { spawnSync("bun"); }',
    'async function start() { await Promise.all([1].map(() => spawnSync("bun"))); } test.each([1])("x", async () => { await start(); });',
    'test("x", () => { const run = () => spawnSync("bun"); run(); });',
    'describe("a", () => { const setup = () => spawnSync("bun"); test("x", () => { setup(); }); }); describe("b", () => { const setup = () => 1; test("y", () => { setup(); }); });',
    'function body() { spawnSync("bun"); } it("case", body);',
    'import { it as check } from "vitest"; check("x", () => { spawnSync("bun"); });',
    'import { $ } from "execa"; async function list() { await $`ls`; } test("x", async () => { await list(); });',
  ];
  checkCases(
    "noColdStartInTest",
    cases.map((code) => 'import { spawnSync } from "node:child_process"; ' + code),
    "fixture.test.js",
    ["Starting a process, runtime or toolchain build inside a test body"],
  );
});

test("allows helpers outside tests and helpers that stay in process", () => {
  const cases = [
    'function start() { spawnSync("bun"); } beforeAll(() => { start(); });',
    'function start() { spawnSync("bun"); } test("x", () => { onTestFinished(() => start()); });',
    'function start() { return 1; } test("x", () => { start(); });',
    'function start() { spawnSync("bun"); } const started = start(); test("x", () => { expect(started).toBe(1); });',
    'function start() { other(); } function other() { return 1; } test("x", () => { start(); });',
  ];
  checkCases(
    "noColdStartInTest",
    cases.map((code) => 'import { spawnSync } from "node:child_process"; ' + code),
    "fixture.test.js",
    [],
  );
});

test("reports promisified processes and Worker harness restarts", () => {
  const cases = [
    'import { execFile } from "node:child_process"; import { promisify } from "node:util"; const execute = promisify(execFile); test("x", async () => { await execute("bun"); });',
    'import { execFile } from "child_process"; import util from "util"; test("x", async () => { await util.promisify(execFile)("bun"); });',
    'import { createTestHarness } from "wrangler"; const server = createTestHarness(); test("x", async () => { await server.listen(); });',
  ];
  checkCases("noColdStartInTest", cases, "fixture.test.js", [
    "Starting a process, runtime or toolchain build inside a test body",
  ]);
});

test("reports restarts of configured harness modules", () => {
  const cases = [
    'import { createTestHarness } from "./harness"; const server = createTestHarness(); test("x", async () => { await server.update({ workers: [] }); });',
    'import { createTestHarness } from "./database"; const server = createTestHarness(); test("x", async () => { await server.reset(); });',
  ];
  checkCases(
    "noColdStartInTest",
    cases,
    "fixture.test.js",
    ["Starting a process, runtime or toolchain build inside a test body"],
    { harnessModules: ["./harness", "./database"] },
  );
  checkCases("noColdStartInTest", cases, "fixture.test.js", []);
});

test("allows in-process promisify, harness hooks and other servers", () => {
  const cases = [
    'import { execFile } from "node:child_process"; import { promisify } from "node:util"; const execute = promisify(execFile); beforeAll(async () => { await execute("bun"); });',
    'import { promisify } from "node:util"; const wait = promisify(setTimeout); test("x", async () => { await wait(1); });',
    'import { createTestHarness } from "wrangler"; const server = createTestHarness(); beforeAll(async () => { await server.listen(); }); test("x", async () => { await server.fetch("/"); });',
    'import { setupServer } from "msw/node"; const network = setupServer(); test("x", () => { network.listen(); });',
  ];
  checkCases("noColdStartInTest", cases, "fixture.test.js", []);
});

test("reports a start behind a helper from a local module", () => {
  const cases = [
    'import { runTool } from "./helper"; test("x", async () => { await runTool(["--version"]); });',
    'import { runTool as run } from "./helper.ts"; test("x", async () => { await run([]); });',
    'import * as helper from "./helper"; test("x", async () => { await helper.runTool([]); });',
    'import { start } from "./arrow"; test("x", () => { start(); });',
    'import { launch } from "./arrow"; test("x", () => { launch(); });',
    'import open from "./default.js"; test("x", async () => { await open(); });',
    'import { relay } from "./nested"; test("x", () => { relay(); });',
    'import app from "./object"; test("x", async () => { await app.bundle(); });',
    'import { runTool } from "./helper"; function check() { return runTool([]); } test("x", async () => { await check(); });',
    'import { database } from "./container"; test("x", async () => { await database(); });',
  ];
  checkCases(
    "noColdStartInTest",
    cases,
    "fixture.test.js",
    ["Starting a process, runtime or toolchain build inside a test body"],
    undefined,
    modules,
  );
});

test("allows in-process local helpers and unresolved modules", () => {
  const cases = [
    'import { sum } from "./helper"; test("x", () => { sum(1, 2); });',
    'import { stop } from "./arrow"; test("x", () => { stop(); });',
    'import { runTool } from "./helper"; beforeAll(async () => { await runTool([]); }); test("x", () => {});',
    'import * as helper from "./helper"; test("x", () => { helper.sum(1, 2); });',
    'import app from "./object"; test("x", () => { app.name.toString(); });',
    'import { start } from "./broken"; test("x", () => { start(); });',
    'import { start } from "./missing"; test("x", () => { start(); });',
    'import { start } from "@acme/arrow"; test("x", () => { start(); });',
    'import { runTool } from "./helper"; test("x", async () => { const runTool = () => 1; runTool(); });',
    'import { card } from "./container"; test("x", () => { card(); });',
  ];
  checkCases("noColdStartInTest", cases, "fixture.test.js", [], undefined, modules);
});

test("replaces the default builders when configured", () => {
  const options = { builders: [{ from: "@acme/bundler", name: "bundle" }] };
  checkCases(
    "noColdStartInTest",
    ['import { bundle } from "@acme/bundler"; test("x", async () => { await bundle(); });'],
    "fixture.test.js",
    ["Starting a process, runtime or toolchain build inside a test body"],
    options,
  );
  checkCases(
    "noColdStartInTest",
    ['import { build } from "vite"; test("x", async () => { await build(); });'],
    "fixture.test.js",
    [],
    options,
  );
});
test("reports an imported start in a test-scoped fixture", () => {
  checkCases(
    "noColdStartInTest",
    [
      'import { test as base } from "vitest"; import { runTool } from "./helper"; base.extend({ tool: async ({}, use) => { await use(await runTool([])); } });',
    ],
    "fixture.test.js",
    ["Starting a process, runtime or toolchain build in a test-scoped fixture"],
    {},
    modules,
  );
});

test("enforces the exact allowance", () => {
  const filename = "fixture.js";
  const options = { allow: { [filename]: 1 } };
  const code = 'test("x", () => { Bun.spawn(["bun"]); });';
  expect(checkRule("noColdStartInTest", { [filename]: code }, options)).toEqual([]);
  expect(checkRule("noColdStartInTest", { [filename]: "" }, options)).toEqual([
    expect.objectContaining({
      message: expect.stringContaining("This file now has 0 cold starts"),
    }),
  ]);
});
