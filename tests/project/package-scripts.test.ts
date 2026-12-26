import { expect, test } from "vitest";
import { checkRule } from "./fixtures.js";

function manifest(scripts: Record<string, string>) {
  return JSON.stringify({ name: "fixture", scripts });
}

test("packageScripts accepts standard task names that call a tool", () => {
  expect(
    bespokeScripts(
      manifest({
        build: "vite build",
        dev: "wrangler dev",
        "lint:oxlint": "oxlint .",
        test: "vitest run",
        typecheck: "tsgo --noEmit",
        typegen: "wrangler types",
      }),
    ),
  ).toStrictEqual([]);
});

test("packageScripts flags suffixed names and TypeScript files run with a runtime", () => {
  expect(
    bespokeScripts(
      manifest({
        "build:image": "docker build .",
        "deploy:wait": "bun run wait.ts",
        evals: "braintrust eval",
        test: "node ../test-config/src/cli.ts run",
        typegen: "bun --bun src/generate.mts && wrangler types",
        dev: "tsx watch.ts",
      }),
    ),
  ).toStrictEqual([
    "build:image",
    "deploy:wait",
    "dev",
    "evals",
    "test",
    "typegen",
  ]);
});

function bespokeScripts(source: string, names?: ReadonlySet<string>) {
  const [message] = checkPackage("app", JSON.parse(source).scripts, { names: names && [...names] });
  return message?.match(/defines bespoke scripts: (.+?)\./u)?.[1]?.split(", ") ?? [];
}

function checkPackage(
  name: string,
  scripts: Record<string, string>,
  options: { allow?: number; names?: string[] } = {},
) {
  const path = `${name}/package.json`;
  const findings = checkRule("packageScripts", {
    [path]: manifest(scripts),
    [`${name}/src/value.ts`]: "export {};",
  }, { names: options.names, allow: options.allow === undefined ? undefined : { [path]: options.allow } });
  expect(findings.every(({ file }) => file === path)).toBe(true);
  return findings.map(({ message }) => message);
}

test("package-scripts reports bespoke scripts and holds allowlist entries to exact counts", () => {
  expect(checkPackage("clean", { build: "vite build" })).toStrictEqual([]);

  expect(
    checkPackage("unlisted", { "check:bundle": "bun check.ts" }),
  ).toStrictEqual([
    expect.stringContaining("defines bespoke scripts: check:bundle"),
  ]);

  expect(
    checkPackage("exact", { evals: "braintrust eval" }, { allow: 1 }),
  ).toStrictEqual([]);

  expect(
    checkPackage(
      "grown",
      { evals: "braintrust eval", bench: "bun bench.ts" },
      { allow: 1 },
    ),
  ).toStrictEqual([expect.stringContaining("defines 2 bespoke scripts")]);

  expect(
    checkPackage("stale", { build: "vite build" }, { allow: 1 }),
  ).toStrictEqual([
    expect.stringContaining("remove its packageScripts allowlist entry"),
  ]);
});

test("packageScripts accepts the task names it is given", () => {
  expect(
    bespokeScripts(
      manifest({ "build:js": "tsdown -F emit-js", evals: "braintrust eval" }),
      new Set(["build:js"]),
    ),
  ).toStrictEqual(["evals"]);
});

test("package-scripts accepts extra standard names from the names option", () => {
  const scripts = {
    "build:js": "tsdown -F emit-js",
    "build:types": "tsdown -F emit-dts",
  };

  expect(
    checkPackage("named", scripts, { names: ["build:js", "build:types"] }),
  ).toStrictEqual([]);

  expect(checkPackage("unnamed", scripts)).toStrictEqual([
    expect.stringContaining("defines bespoke scripts: build:js, build:types"),
  ]);

  expect(
    checkPackage(
      "still-runs-source",
      { "build:js": "bun build.ts" },
      {
        names: ["build:js"],
      },
    ),
  ).toStrictEqual([
    expect.stringContaining("defines bespoke scripts: build:js"),
  ]);
});
