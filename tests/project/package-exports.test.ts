import { expect, test } from "vitest";
import { fixture } from "../fixture.js";
import { checkRule } from "./fixtures.js";

function check(manifest: object) {
  const findings = checkRule("packageExports", {
    "package.json": JSON.stringify(manifest),
    "src/nested/client.ts": "export {};",
  });
  return { status: findings.length ? 1 : 0, stdout: JSON.stringify(findings) };
}

test.each([
  "./src/*.ts",
  "./src/*.tsx",
  "./src/*",
  "./*.js",
  "./*",
  "./src/../src/*.mts",
])("rejects root source wildcard %s through nested conditions", (target) => {
  const result = check({
    exports: {
      "./*": { import: { monorepo: target, default: "./dist/*.js" } },
    },
  });

  expect(result.status).toBe(1);
  expect(result.stdout).toContain("packageExports");
  expect(result.stdout).toContain(target);
});

test.each([
  "./src/client.ts",
  "./src/schema/*.ts",
  "./src/*/index.ts",
  "./dist/*.js",
  "./*.json",
  "./src/*.css",
])("allows explicit entrypoints, namespaces and assets: %s", (target) => {
  expect(check({ exports: { "./*": target } }).status).toBe(0);
});

test("checks fallback arrays while respecting null exclusions", () => {
  const result = check({
    exports: { "./*": [null, "./src/*.ts"], "./private/*": null },
  });

  expect(result.status).toBe(1);
  expect(result.stdout).toContain("./src/*.ts");
});

test("allows private aliases and packages without exports", () => {
  expect(check({ imports: { "#*": "./src/*.ts" } }).status).toBe(0);
});

test("restriction preset checks a directly selected manifest", () => {
  const project = fixture({
    "package.json": '{"exports":{"./*":"./src/*.ts"}}',
    "landmines.config.js": 'module.exports = { presets: ["restriction"] };',
  });
  try {
    const result = project.check({ args: ["--json", "package.json"] });
    expect(result.stderr).toBe("");
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stdout).findings).toEqual([
      expect.objectContaining({ rule: "packageExports", file: "package.json" }),
    ]);
  } finally {
    project.cleanup();
  }
});

test("attributes a scoped check to its owning manifest once", () => {
  const files = {
    "packages/app/package.json": '{"exports":"./src/*"}',
    "packages/app/src/a.ts": "export {};",
    "packages/app/src/b.ts": "export {};",
    "packages/other/package.json": '{"exports":"./*"}',
    "packages/other/src/index.ts": "export {};",
  };
  expect(checkRule("packageExports", files, {}, ["packages/app/src"])).toEqual([
    expect.objectContaining({ file: "packages/app/package.json" }),
  ]);
  expect(checkRule("packageExports", files, {
    ignore: ["**/package.json"],
  }, ["packages/app/src"])).toEqual([]);
});
