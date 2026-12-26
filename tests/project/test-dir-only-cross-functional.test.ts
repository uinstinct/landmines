import { checkRule } from "./fixtures.js";
import { expect, test } from "vitest";

function checkLayout(files: Record<string, string>, allow?: Record<string, number>, options = {}) {
  return checkRule("testDirOnlyCrossFunctional", files, { ...options, allow }, Object.keys(files).filter((file) => /\.[cm]?[jt]sx?$/u.test(file)));
}

const unit =
  'import { expect, test } from "vitest";\nimport { value } from "../src/value";\ntest("value", () => { expect(value).toBe(1); });\n';

function workspace(name: string, tests: Record<string, string>) {
  return {
    [`${name}/package.json`]: JSON.stringify({ name, type: "module" }),
    [`${name}/src/value.ts`]: "export const value = 1;\n",
    ...Object.fromEntries(
      Object.entries(tests).map(([file, code]) => [`${name}/${file}`, code]),
    ),
  };
}

test("test-dir-only-cross-functional reports unit tests in test directories", () => {
  const diagnostics = checkLayout({
    ...workspace("package", {
      "test/value.test.ts": unit,
      "src/area/area.ts": "export const area = 1;\n",
      "src/area/test/area.test.ts":
        'import { area } from "../area";\nexport const checked = area;\n',
    }),
  });

  expect(diagnostics.map(({ file }) => file).toSorted()).toStrictEqual([
    "package/src/area/test/area.test.ts",
    "package/test/value.test.ts",
  ]);

  expect(diagnostics[0]?.message).toContain(
    "test directories hold only end-to-end, integration, Worker runtime and black-box suites",
  );
});

test("test-dir-only-cross-functional accepts colocated, black-box and cross-functional suites", () => {
  expect(
    checkLayout({
      ...workspace("package", {
        "src/value.test.ts": unit.replace("../src/value", "./value"),
        "test/black-box.test.ts":
          'import { expect, test } from "vitest";\ntest("runs", () => { expect(1).toBe(1); });\n',
        "test/value.integration.test.ts": unit,
        "test/e2e/value.test.ts": unit.replaceAll("../src", "../../src"),
        "test/worker.test.ts": `import { SELF } from "cloudflare:test";\n${unit}await SELF.fetch("https://example.com");\n`,
      }),
    }),
  ).toStrictEqual([]);
});

test("test-dir-only-cross-functional accepts suites matching configured cross-functional patterns", () => {
  const files = workspace("package", {
    "test/harness.test.ts": `import { startHarness } from "@acme/harness";\n${unit}`,
  });

  expect(
    checkLayout(files, undefined, {
      crossFunctional: ["[\"']@acme/harness[\"']"],
    }),
  ).toStrictEqual([]);

  expect(
    checkLayout(files).map(
      ({ file }) => file,
    ),
  ).toStrictEqual(["package/test/harness.test.ts"]);
});

test("test-dir-only-cross-functional holds an allowlist entry to its exact count", () => {
  const diagnostics = checkLayout(
    {
      ...workspace("exact", { "test/a.test.ts": unit, "test/b.test.ts": unit }),
      ...workspace("grown", { "test/a.test.ts": unit, "test/b.test.ts": unit }),
      ...workspace("stale", { "test/a.test.ts": unit }),
      ...workspace("resolved", {
        "test/a.integration.test.ts": unit,
        "src/value.test.ts": unit.replace("../src/value", "./value"),
      }),
    },
    {
      "exact/test": 2,
      "grown/test": 1,
      "stale/test": 2,
      "resolved/test": 1,
    },
  );

  const message = (name: string) =>
    diagnostics.find(({ file }) => file.startsWith(`${name}/`))?.message;

  expect(diagnostics).toHaveLength(3);
  expect(message("exact")).toBeUndefined();
  expect(message("grown")).toContain("holds 2 unit tests");

  expect(message("stale")).toContain(
    "lower its testDirOnlyCrossFunctional allowlist entry from 2 to 1",
  );

  expect(message("resolved")).toContain(
    "remove its testDirOnlyCrossFunctional allowlist entry",
  );
});

// The Baseline skips this file: its parser reads `<T>` as JSX and it treats the error as "no imports".
test("reports a TypeScript unit test that uses generic arrow functions", () => {
  const findings = checkLayout({
    "package.json": '{"type":"module"}',
    "src/route.ts": "export const route = 1;",
    "test/arrow.test.ts": 'import { route } from "../src/route"; const same = <T>(value: T) => value; same(route);',
  });
  expect(findings.map(({ file }) => file)).toEqual(["test/arrow.test.ts"]);
});
