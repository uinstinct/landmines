import { expect, test } from "vitest";
import { fixture } from "./fixture.js";

test("Check reports a fixed sleep at its call site", () => {
  const project = fixture({
    "example.test.ts": 'test("example", async () => { await Bun.sleep(20); });',
  });
  try {
    const result = project.check();
    expect(result.code, result.stderr).toBe(1);
    expect(JSON.parse(result.stdout).findings).toEqual([
      expect.objectContaining({
        rule: "noFixedSleep",
        severity: "error",
        file: "example.test.ts",
        line: 1,
        column: 31,
      }),
    ]);
  } finally {
    project.cleanup();
  }
});

test("Project Rules use Biome coverage and apply their own exception patterns", () => {
  const code = 'test("example", async () => { await Bun.sleep(20); });';
  const project = fixture({
    "landmines.config.js": `module.exports = { presets: [], rules: {
      noFixedSleep: ["warn", { ignore: ["**/legacy/**"] }]
    } };`,
    "biome.json": '{"linter":{"includes":["**","!**/excluded.test.ts"]}}',
    ".gitignore": "generated/\n",
    "src/active.test.ts": `// biome-ignore lint/plugin: legacy\n${code}`,
    "src/excluded.test.ts": code,
    "src/legacy/ignored.test.ts": code,
    "generated/ignored.test.ts": code,
    "packages/ui/biome.json": '{"files":{"includes":["**","!nested-hidden.test.ts"]}}',
    "packages/ui/nested-hidden.test.ts": code,
    "packages/ui/nested.test.ts": code,
  });
  try {
    const all = project.check();
    expect(all.code, all.stderr).toBe(0);
    expect(JSON.parse(all.stdout)).toMatchObject({
      summary: { errors: 0, warnings: 2 },
      findings: [
        { file: "packages/ui/nested.test.ts", rule: "noFixedSleep", severity: "warn" },
        { file: "src/active.test.ts", rule: "noFixedSleep", severity: "warn" },
      ],
    });

    const scoped = project.check({ args: ["--json", "src"] });
    expect(scoped.code, scoped.stderr).toBe(0);
    expect(JSON.parse(scoped.stdout).findings).toMatchObject([
      { file: "src/active.test.ts", rule: "noFixedSleep", severity: "warn" },
    ]);

    project.write("src/active.test.ts", 'test("example", async () => { await ready; });');
    expect(JSON.parse(project.check({ args: ["--json", "src"] }).stdout).findings).toEqual([]);
  } finally {
    project.cleanup();
  }
});

test("Check parses JSX in JavaScript files admitted by Biome", () => {
  const project = fixture({
    "jsx.test.js":
      'const button = <button />; test("example", async () => { await Bun.sleep(20); });',
  });
  try {
    const result = project.check();
    expect(result.code, result.stderr).toBe(1);
    expect(JSON.parse(result.stdout).findings).toMatchObject([
      { file: "jsx.test.js", rule: "noFixedSleep" },
    ]);
  } finally {
    project.cleanup();
  }
});
