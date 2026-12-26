import { expect, test } from "vitest";
import { fixture, verdicts, withProject } from "./fixture.js";

test("a misspelled rule fails the check with a settings diagnostic", () => {
  const project = fixture({
    "landmines.config.js": 'export default { rules: { noSilentCach: "off" } };',
  });
  try {
    const result = project.check();
    expect(result.code).toBe(2);
    expect(result.stderr).toMatch(/landmines\.config\.js.*Unknown rule "noSilentCach"/);
    expect(result.stdout).toBe("");
  } finally {
    project.cleanup();
  }
});

test("checks a project without a settings file", () => {
  const project = fixture({ "src/index.ts": "export const value = 1;" });
  try {
    const result = project.check();
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      summary: { errors: 0, warnings: 0 },
      findings: [],
    });
    expect(result.stderr).toBe("");
  } finally {
    project.cleanup();
  }
});

test("accepts all seven presets and explicit overrides with Baseline options", () => {
  const project = fixture({
    "package.json": '{"type":"module"}',
    "landmines.config.js": `export default {
      presets: ["recommended", "correctness", "suspicious", "pedantic", "style", "restriction", "all"],
      rules: {
        noSilentCatch: "off",
        noExplicitReturnTypes: "error",
        maxFileLines: ["warn", { max: 250, allow: { "src/legacy.ts": 500 } }],
        noComments: ["warn", { allow: ["NOTE"], publicApi: ["src/index"] }],
        noColdStartInTest: ["warn", {
          builders: [{ from: "tools", name: "build" }],
          harnessModules: ["tools"],
          ignore: ["test/legacy/**"],
        }],
      },
    };`,
  });
  try {
    const result = project.check();
    expect(result.code).toBe(0);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout).findings).toEqual([]);
  } finally {
    project.cleanup();
  }
});

test.each([
  ['{ presets: ["unknown"] }', /presets\[0\]/],
  ['{ presets: "all" }', /presets/],
  ['{ rules: { ["__proto__"]: "off" } }', /Unknown rule "__proto__"/],
  ['{ rules: { noSilentCatch: "warning" } }', /noSilentCatch.*"warn"/],
  ['{ rules: { maxFileLines: ["warn", { max: 0 }] } }', /maxFileLines[\s\S]*max/],
  ['{ rules: { noSilentCatch: ["error", { allow: { "test.ts": -1 } }] } }', /noSilentCatch[\s\S]*allow/],
  ['{ rules: { noFixedSleep: ["warn", { ignores: ["test.ts"] }] } }', /noFixedSleep[\s\S]*ignores/],
  ['{ rules: { noSilentCatch: ["error", { ignore: ["test.ts"] }] } }', /noSilentCatch[\s\S]*ignore/],
  ['{ rules: { noFixedSleep: ["warn", { ignore: [42] }] } }', /noFixedSleep[\s\S]*ignore/],
  ['{ rules: { noColdStartInTest: ["error", { builders: [{ name: "start" }] }] } }', /noColdStartInTest[\s\S]*builders/],
  ['{ rules: { noComments: ["warn", { publicApi: ["["] }] } }', /noComments[\s\S]*regular expression/],
])("rejects invalid settings %s", (config, diagnostic) => {
  const project = fixture({ "landmines.config.js": `module.exports = ${config};` });
  try {
    const result = project.check();
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("landmines.config.js");
    expect(result.stderr).toMatch(diagnostic);
    expect(result.stdout).toBe("");
  } finally {
    project.cleanup();
  }
});

test("loads current settings from the repository root for nested packages", () => {
  const project = fixture({
    ".git": "gitdir: elsewhere",
    "landmines.config.js": "module.exports = { presets: [] };",
    "packages/app/package.json": '{"type":"module"}',
    "packages/app/landmines.config.js": "throw new Error('nested settings loaded');",
  });
  try {
    expect(project.check({ cwd: "packages/app" }).code).toBe(0);
    project.write("landmines.config.js", "throw new Error('settings changed');");
    const result = project.check({ cwd: "packages/app" });
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("settings changed");
  } finally {
    project.cleanup();
  }
});

test("requires the settings file to export its config", () => {
  const project = fixture({ "landmines.config.js": "export const config = {};" });
  try {
    const result = project.check();
    expect(result.code).toBe(2);
    expect(result.stderr).toMatch(/landmines\.config\.js.*Expected a default export/);
  } finally {
    project.cleanup();
  }
});

const silent = "flush().catch(() => {});";
const manifests = { module: '{"type":"module"}', commonjs: '{"type":"commonjs"}', untyped: "{}" };

test.each(Object.entries(manifests))("both export styles configure Native Rules in a %s package", (_, manifest) => {
  withProject({ "package.json": manifest, "input.ts": silent }, (project) => {
    for (const statement of ["export default", "module.exports ="]) {
      project.write("landmines.config.js", `${statement} { presets: [], rules: { noSilentCatch: "warn" } };`);
      expect(verdicts(project), statement).toMatchObject({ code: 0, findings: ["noSilentCatch input.ts:1:1"] });
      project.write("landmines.config.js", `${statement} { presets: [], rules: { noSilentCatch: "error" } };`);
      expect(verdicts(project).code, statement).toBe(1);
      project.write("landmines.config.js", `${statement} { rules: { noSilentCatch: "off" } };`);
      expect(verdicts(project).findings, statement).toEqual([]);
    }
  });
}, 20_000);

test.each(Object.entries(manifests))("a Biome config in a %s package reads the settings file directly", (_, manifest) => {
  withProject({
    "package.json": manifest,
    "input.ts": silent,
    "long.ts": "work();\nwork();\n",
    "biome.json": JSON.stringify({
      files: { includes: ["*.ts"] },
      linter: { rules: { preset: "none" } },
      plugins: ["noSilentCatch.js", "style-restriction/maxFileLines.js"]
        .map((name) => `./node_modules/biome-plugin-landmines/dist/native/${name}`),
    }),
  }, (project) => {
    project.install();
    for (const statement of ["export default", "module.exports ="]) {
      project.write("landmines.config.js", `${statement} { rules: { noSilentCatch: "error", maxFileLines: ["error", { max: 1 }] } };`);
      const failed = project.biome("lint");
      expect(failed.code, failed.output).toBe(1);
      expect(failed.output).toContain("landmines/noSilentCatch: ");
      expect(failed.output).toContain("landmines/maxFileLines: This file has 2 lines (limit 1)");
      project.write("landmines.config.js", `${statement} { rules: { noSilentCatch: "off", maxFileLines: ["error", { allow: { "long.ts": 3 } }] } };`);
      const stale = project.biome("lint");
      expect(stale.output).toContain("remove its maxFileLines allowlist entry long.ts");
      expect(stale.output).not.toContain("noSilentCatch");
    }
  });
}, 20_000);

test("output from the settings file stays out of the JSON report", () => {
  withProject({
    "landmines.config.js": 'console.log("loading"); console.info("more"); export default { presets: [], rules: { noSilentCatch: "error" } };',
    "input.ts": silent,
  }, (project) => {
    const result = project.check();
    expect(JSON.parse(result.stdout)).toMatchObject({ summary: { errors: 1 } });
    expect(result.stderr).toBe("loading\nmore\n");
  });
});
