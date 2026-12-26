import { expect, test } from "vitest";
import { verdicts, withProject } from "./fixture.js";

const settings = (rules: object) => `export default ${JSON.stringify({ presets: [], rules })};`;
const code = "export const value = 1;";

test("a selected file gives the same directory verdict as a full Check", () => {
  withProject({
    "landmines.config.js": settings({
      maxFilesPerDirectory: ["error", { max: 2, allow: { "src/stale": 9, "src/exact": 3 } }],
      noPrefixCluster: ["error", { allow: { "src/exact/order-*": 3, "src/grown/order-*": 2 } }],
    }),
    ...Object.fromEntries(["many", "stale", "exact", "grown"].flatMap((directory) =>
      ["order-a", "order-b", "order-c"].map((name) => [`src/${directory}/${name}.ts`, code]))),
    "src/few/one.ts": code,
    "src/few/broken.ts": "const =",
    "src/few/ignored.gen.ts": code,
    "biome.json": '{"files":{"includes":["**","!**/*.gen.ts"]}}',
  }, (project) => {
    const full = verdicts(project);
    for (const directory of ["many", "stale", "exact", "grown"]) {
      const expected = full.findings.map((finding, index) => `${finding} ${full.messages[index]}`)
        .filter((finding) => finding.includes(`src/${directory}/`));
      expect(expected.length, directory).toBe(directory === "exact" ? 0 : 2);
      for (const path of [`src/${directory}/order-c.ts`, `src/${directory}`]) {
        const { findings, messages } = verdicts(project, path);
        expect(findings.map((finding, index) => `${finding} ${messages[index]}`), path).toEqual(expected);
      }
    }
    expect(verdicts(project, "src/few/one.ts")).toMatchObject({ code: 0, findings: [] });
    expect(verdicts(project, "src/many/order-b.ts", "src/exact").findings).toEqual([
      "maxFilesPerDirectory src/many/order-a.ts:1:1", "noPrefixCluster src/many/order-a.ts:1:1",
    ]);
  });
}, 20_000);

test("a file Biome cannot parse still counts towards its directory, selected or not", () => {
  withProject({
    "landmines.config.js": settings({ maxFilesPerDirectory: ["error", { max: 2 }] }),
    "src/a.ts": "const =", "src/b.ts": code, "src/c.ts": code,
  }, (project) => {
    expect(verdicts(project).findings).toEqual(["maxFilesPerDirectory src/a.ts:1:1", "parse src/a.ts:1:7"]);
    expect(verdicts(project, "src/b.ts").findings).toEqual(["maxFilesPerDirectory src/a.ts:1:1"]);
  });
});

test("a selected file gives the same allowlisted scripts and test folder verdicts as a full Check", () => {
  withProject({
    "package.json": '{"name":"app"}',
    "landmines.config.js": settings({
      noScriptsDirectory: ["error", { allow: { scripts: 1, "tools/scripts": 2 } }],
      testDirOnlyCrossFunctional: ["error", { allow: { test: 1 } }],
    }),
    "scripts/a.ts": code, "scripts/nested/b.ts": code,
    "tools/scripts/c.ts": code, "tools/scripts/d.ts": code,
    "free/scripts/e.ts": code, "free/scripts/f.ts": code,
    "src/subject.ts": code,
    "test/a.test.ts": 'import "../src/subject";', "test/nested/b.test.ts": 'import "../../src/subject";',
  }, (project) => {
    expect(verdicts(project).findings).toEqual([
      "noScriptsDirectory free/scripts/e.ts:1:1", "noScriptsDirectory free/scripts/f.ts:1:1",
      "noScriptsDirectory scripts/a.ts:1:1", "testDirOnlyCrossFunctional test/a.test.ts:1:1",
    ]);
    expect(verdicts(project, "scripts/nested/b.ts").findings).toEqual(["noScriptsDirectory scripts/a.ts:1:1"]);
    expect(verdicts(project, "free/scripts/f.ts").findings).toEqual(["noScriptsDirectory free/scripts/f.ts:1:1"]);
    expect(verdicts(project, "tools/scripts/d.ts").findings).toEqual([]);
    expect(verdicts(project, "test/nested").findings).toEqual(["testDirOnlyCrossFunctional test/a.test.ts:1:1"]);
  });
});

test("a selected file reports its broken package manifest as a parse error", () => {
  withProject({
    "landmines.config.js": settings({ packageScripts: "warn", packageExports: "error" }),
    "package.json": '{"scripts":',
    "src/a.ts": code,
  }, (project) => {
    expect(verdicts(project, "src/a.ts")).toMatchObject({ code: 1, findings: ["parse package.json"] });
    expect(verdicts(project).findings[0]).toMatch(/^parse package\.json/);
  });
});
