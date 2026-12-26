import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { fixture } from "./fixture.js";

test("checks nested packages using their Biome file and parser settings", () => {
  const project = fixture({
    "biome.jsonc": '{ // Root allows JSON comments\n "json": { "parser": { "allowComments": true } } }',
    ".gitignore": "ignored/\n",
    "ignored/broken.ts": "const =",
    "packages/independent/biome.json": '{"files":{"includes":["**","!ignored.ts"]},"plugins":["./missing.grit"]}',
    "packages/independent/ignored.ts": "const =",
    "packages/independent/broken.ts": "const =",
    "packages/inherited/biome.json": '{"extends":"//"}',
    "packages/inherited/valid.json": "// allowed\n{}",
    "packages/inherited/broken.ts": "const =",
  });
  try {
    const result = project.check();
    expect(result.code, result.stderr).toBe(1);
    const report = JSON.parse(result.stdout);
    expect(report.summary, result.stdout).toEqual({ errors: 2, warnings: 0 });
    expect(report.findings.map(({ file }: { file: string }) => file)).toEqual([
      "packages/independent/broken.ts",
      "packages/inherited/broken.ts",
    ]);
    const selected = project.check({ cwd: "packages/inherited", args: ["broken.ts", "--json"] });
    expect(selected.code, selected.stderr).toBe(1);
    expect(JSON.parse(selected.stdout).findings).toMatchObject([
      { file: "packages/inherited/broken.ts", rule: "parse" },
    ]);
  } finally {
    project.cleanup();
  }
});

test("reports a syntax error even with no implemented rules enabled", () => {
  const project = fixture({
    "landmines.config.js": "module.exports = { presets: [] };",
    "src/broken.ts": "const =",
  });
  try {
    const result = project.check();
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stdout)).toMatchObject({
      summary: { errors: 1, warnings: 0 },
      findings: [{ rule: "parse", severity: "error", file: "src/broken.ts", line: 1, column: 7 }],
    });
  } finally {
    project.cleanup();
  }
});

test("uses shared Biome settings without changing the project config on a fix run", () => {
  const config = '{"extends":["./shared.jsonc"],"plugins":["./uninstalled.grit"]}';
  const project = fixture({
    "biome.json": config,
    "shared.jsonc": '{ "files": { "includes": ["src/**"] }, "linter": { "includes": ["src/**", "!src/ignored.ts"] } }',
    "broken.ts": "const =",
    "src/ignored.ts": "const =",
    "src/broken.ts": "const =",
  });
  try {
    const result = project.check({ args: ["--fix", ".", "src/broken.ts"] });
    expect(result.code, result.stderr).toBe(1);
    expect(result.stdout).toMatch(/^src\/broken\.ts:1:7 error parse .+\n1 errors, 0 warnings\n$/);
    expect(readFileSync(join(project.root, "biome.json"), "utf8")).toBe(config);
    expect(readFileSync(join(project.root, "src/broken.ts"), "utf8")).toBe("const =");
  } finally {
    project.cleanup();
  }
});
