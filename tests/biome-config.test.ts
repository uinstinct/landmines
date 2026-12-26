import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { verdicts, withProject } from "./fixture.js";

const silent = "flush().catch(() => {});\n";
const settings = 'export default { presets: [], rules: { noSilentCatch: "error" } };';

test("Check runs Native Rules on files matched by an override and keeps the override's settings", () => {
  const config = JSON.stringify({
    plugins: ["./missing.grit"],
    overrides: [
      { includes: ["src/**"], plugins: ["./missing.grit"], linter: { rules: { suspicious: { noDebugger: "error" } } } },
      { includes: ["**/*.config.json"], json: { parser: { allowComments: true } } },
    ],
  });
  withProject({
    "biome.json": config,
    "landmines.config.js": settings,
    "src/matched.ts": `debugger;\n${silent}`,
    "other.ts": silent,
    "commented.config.json": "// allowed by the override\n{}",
    "commented.json": "// not allowed here",
  }, (project) => {
    expect(verdicts(project)).toMatchObject({
      code: 1,
      findings: ["parse commented.json:1:1", "noSilentCatch other.ts:1:1", "noSilentCatch src/matched.ts:2:1"],
    });
    expect(readFileSync(join(project.root, "biome.json"), "utf8")).toBe(config);
  });
});

test("Check runs every rule where the Biome config turns its linter off", () => {
  const off = '{"linter":{"enabled":false},"overrides":[{"includes":["extra/**"],"linter":{"enabled":false}}]}';
  const languages = '{"javascript":{"linter":{"enabled":false}},"overrides":[{"includes":["*.js"],"javascript":{"linter":{"enabled":false}}}]}';
  withProject({
    "biome.json": off,
    "landmines.config.js": 'export default { presets: [], rules: { noSilentCatch: "error", noFixedSleep: "error" } };',
    "a.ts": silent,
    "extra/b.ts": silent,
    "c.test.ts": 'test("waits", async () => { await Bun.sleep(20); });',
    "packages/standalone/biome.json": off,
    "packages/standalone/d.ts": silent,
    "packages/inherited/biome.json": '{"extends":"//","linter":{"enabled":false}}',
    "packages/inherited/e.ts": silent,
    "packages/languages/biome.json": languages,
    "packages/languages/f.js": silent,
    "packages/languages/g.ts": silent,
  }, (project) => {
    expect(verdicts(project)).toMatchObject({
      code: 1,
      findings: [
        "noSilentCatch a.ts:1:1",
        "noFixedSleep c.test.ts:1:29",
        "noSilentCatch extra/b.ts:1:1",
        "noSilentCatch packages/inherited/e.ts:1:1",
        "noSilentCatch packages/languages/f.js:1:1",
        "noSilentCatch packages/languages/g.ts:1:1",
        "noSilentCatch packages/standalone/d.ts:1:1",
      ],
    });
  });
});

test.each(["biome.json", "biome.jsonc", ".biome.json", ".biome.jsonc"])("Check follows %s at the root and in a package", (name) => {
  withProject({
    [name]: '{"files":{"includes":["**","!ignored.ts"]}}',
    "landmines.config.js": settings,
    "ignored.ts": silent,
    "checked.ts": silent,
    [`packages/app/${name}`]: '{"root":false,"plugins":["./missing.grit"],"files":{"includes":["**","!skipped.ts"]}}',
    "packages/app/skipped.ts": silent,
    "packages/app/checked.ts": silent,
  }, (project) => {
    expect(verdicts(project)).toMatchObject({
      code: 1, findings: ["noSilentCatch checked.ts:1:1", "noSilentCatch packages/app/checked.ts:1:1"],
    });
    // Without .git, the Biome config marks the project root.
    const nested = project.check({ cwd: "packages/app", args: ["--json", "checked.ts"] });
    expect(JSON.parse(nested.stdout).findings).toMatchObject([{ file: "packages/app/checked.ts" }]);
  });
});

test("Check picks the same config as Biome when a folder has several", () => {
  const only = (name: string) => `{"files":{"includes":["${name}"]}}`;
  withProject({
    "landmines.config.js": settings,
    "biome.json": only("a.ts"), "biome.jsonc": only("b.ts"), ".biome.json": only("c.ts"), ".biome.jsonc": only("d.ts"),
    "a.ts": silent, "b.ts": silent, "c.ts": silent, "d.ts": silent,
    "e/biome.jsonc": only("b.ts"), "e/.biome.json": only("c.ts"), "e/b.ts": silent, "e/c.ts": silent,
  }, (project) => {
    expect(verdicts(project).findings).toEqual(["noSilentCatch a.ts:1:1"]);
    project.write("biome.json", '{"files":{"includes":["e/**"]}}');
    expect(verdicts(project).findings).toEqual(["noSilentCatch e/b.ts:1:1"]);
  });
});

test("Check reports a file over Biome's size limit instead of passing it", () => {
  withProject({
    "biome.json": '{"files":{"maxSize":200}}',
    "landmines.config.js": 'export default { presets: [], rules: { noSilentCatch: "warn", noFixedSleep: "warn" } };',
    "big.test.ts": `test("waits", async () => { await Bun.sleep(20); });\n${"work();\n".repeat(40)}`,
    "small.ts": "work();",
  }, (project) => {
    for (const paths of [[], ["big.test.ts"]]) {
      const { code, findings, messages } = verdicts(project, ...paths);
      expect(code).toBe(1);
      expect(findings).toEqual(["unchecked big.test.ts"]);
      expect(messages[0]).toMatch(/not checked.*files\.maxSize/s);
    }
  });
});
