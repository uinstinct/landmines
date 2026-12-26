import { checkRule } from "./fixtures.js";
import { expect, test } from "vitest";

function checkLayout(files: Record<string, string>, allow?: Record<string, number>, options = {}) {
  return checkRule("noScriptsDirectory", files, { ...options, allow }, Object.keys(files).filter((file) => /\.[cm]?[jt]sx?$/u.test(file)));
}

const code = "export const value = 1;\n";

test("no-scripts-directory reports every file in an unlisted scripts folder", () => {
  const diagnostics = checkLayout({
    "package/scripts/sync.ts": code,
    "package/scripts/nested/plan.ts": code,
    "package/src/scripts.ts": code,
    "package/src/value.ts": code,
  });

  expect(diagnostics.map(({ file }) => file).toSorted()).toStrictEqual([
    "package/scripts/nested/plan.ts",
    "package/scripts/sync.ts",
  ]);

  expect(diagnostics[0]?.message).toContain("is a scripts folder");
});

test("no-scripts-directory holds an allowlist entry to its exact file count", () => {
  const diagnostics = checkLayout(
    {
      "exact/scripts/a.ts": code,
      "exact/scripts/run.sh": "echo run\n",
      "grown/scripts/a.ts": code,
      "grown/scripts/b.ts": code,
      "stale/scripts/a.ts": code,
    },
    { "exact/scripts": 2, "grown/scripts": 1, "stale/scripts": 2 },
  );

  const message = (name: string) =>
    diagnostics.find(({ file }) => file.startsWith(`${name}/`))?.message;

  expect(diagnostics).toHaveLength(2);
  expect(message("exact")).toBeUndefined();
  expect(message("grown")).toContain("holds 2 files");

  expect(message("stale")).toContain(
    "lower its noScriptsDirectory allowlist entry from 2 to 1",
  );
});
