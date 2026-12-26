import { expect, test } from "vitest";
import { fixture, verdicts, withProject } from "./fixture.js";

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

test("ignore patterns match files and folders whose names start with a dot", () => {
  const settings = (pattern: string) => `export default { presets: [], rules: {
    noGithubScripts: ["error", { ignore: ["${pattern}"] }],
    noFixedSleep: ["error", { ignore: ["${pattern}"] }],
  } };`;
  const sleep = 'test("waits", async () => { await Bun.sleep(20); });';
  withProject({
    ".git/HEAD": "ref: refs/heads/main",
    ".github/a.sh": "echo a",
    ".github/scripts/b.py": "print()",
    ".config/c.test.ts": sleep,
    "src/.d.test.ts": sleep,
  }, (project) => {
    const findings = ["noFixedSleep .config/c.test.ts:1:29", "noGithubScripts .github/a.sh",
      "noGithubScripts .github/scripts/b.py", "noFixedSleep src/.d.test.ts:1:29"];
    for (const [pattern, ignored] of [
      ["none", []], ["**", [0, 1, 2, 3]], ["**/*.sh", [1]], ["**/*.test.ts", [0, 3]], ["src/*", [3]],
      ["**/scripts/**", [2]], [".github/*", [1]], [".github/**", [1, 2]], ["{.github,.config}/**", [0, 1, 2]],
      ["./.github/a.sh", [1]], ["*/[ac].*", [0, 1]],
    ] as [string, number[]][]) {
      project.write("landmines.config.js", settings(pattern));
      expect(verdicts(project).findings, pattern).toEqual(findings.filter((_, index) => !ignored.includes(index)));
    }
  });
}, 20_000);

test("Project Rules check the scripts in Vue, Svelte and Astro files at their own positions", () => {
  const wait = "await page.waitForTimeout(100);";
  withProject({
    "landmines.config.js": 'export default { presets: [], rules: { noFixedSleep: "error", noScriptsDirectory: "error" } };',
    "View.vue": `<template>\n  <p>{{ 1 < 2 }}</p>\n</template>\n<script>\nexport default {};\n</script>\n<script setup lang="ts">\n  const page = usePage() as Page; ${wait}\n</script>\n`,
    "Store.svelte": `<script module>\r\n  export const a = 1;\r\n</script>\r\n<script lang="ts">\r\n  let page: Page; ${wait}\r\n</script>\r\n<!-- <script>const =</script> -->\r\n`,
    "index.astro": `---\nconst page: Page = await open();\n${wait}\n---\n<p>{page}</p>\n<script>\n  ${wait}\n</script>\n<script type="application/ld+json">{"a": 1}</script>\n`,
    "scripts/Tool.vue": "<template><p /></template>\n",
  }, (project) => {
    expect(verdicts(project)).toMatchObject({
      code: 1,
      findings: [
        "noFixedSleep index.astro:3:7", "noFixedSleep index.astro:7:9",
        "noScriptsDirectory scripts/Tool.vue:1:1",
        "noFixedSleep Store.svelte:5:25", "noFixedSleep View.vue:8:41",
      ],
    });
  });
});
