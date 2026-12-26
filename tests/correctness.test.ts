import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { fixture } from "./fixture.js";

type Case = {
  code: string;
  file?: string;
  count: number;
  allow?: Record<string, number>;
  messages?: string[];
  stale?: boolean;
};
type Finding = { file: string; rule: string; severity: string; message: string; line: number; column: number };

const rules = [
  "noSilentCatch",
  "noProjectMaxWorkers",
  "noConditionalExpect",
  "noSelfContainerQuery",
  "noStaleRenderAssertion",
  "strictMsw",
];

// Source: @interfere/landmines 0.5.0, packages/landmines/src/rules/*.test.ts. See LICENSE.
test.each(rules)("%s matches its Baseline cases through Check", (rule) => {
  const cases: Case[] = JSON.parse(readFileSync(new URL(`./fixtures/correctness/${rule}.json`, import.meta.url), "utf8"));
  const rows = cases.map((item, index) => ({
    ...item,
    path: `case-${index}/${item.file ?? "fixture.ts"}`,
  }));
  const allow = Object.assign({}, ...rows.map(({ path, allow }) =>
    allow ? { [path]: Object.values(allow)[0] } : {},
  ));
  const setting = Object.keys(allow).length ? ["error", { allow }] : "error";
  const project = fixture({
    ...Object.fromEntries(rows.map(({ path, code }) => [path, code])),
    "landmines.config.js": `export default ${JSON.stringify({ presets: [], rules: { [rule]: setting } })};`,
  });
  try {
    const result = project.check();
    expect(result.code, result.stderr || result.stdout).toBe(1);
    const { findings }: { findings: Finding[] } = JSON.parse(result.stdout);
    for (const { path, count, code, messages, stale } of rows) {
      const matched = findings.filter(({ file }) => file === path);
      expect(matched, `${path}: ${code}`).toHaveLength(count);
      for (const finding of matched) {
        expect(finding).toMatchObject({ rule, severity: "error" });
        expect(finding.line).toBeGreaterThan(0);
        expect(finding.column).toBeGreaterThan(0);
        for (const message of messages ?? []) expect(finding.message).toContain(message);
        if (stale) expect(finding.message).toContain("landmines.config.js");
      }
    }
    expect(findings).toHaveLength(rows.reduce((count, item) => count + item.count, 0));
  } finally {
    project.cleanup();
  }
});

test("Check applies project-relative allowances and Biome suppressions in a nested package", () => {
  const project = fixture({
    "biome.json": "{}",
    "packages/worker/biome.json": '{"extends":"//"}',
    "landmines.config.js": `export default {
      presets: [],
      rules: { noSilentCatch: ["warn", { allow: { "packages/worker/allowed.ts": 1 } }] },
    };`,
    "packages/worker/allowed.ts": "flush().catch(() => {});",
    "packages/worker/suppressed.ts": "// biome-ignore lint/plugin/noSilentCatch: intentional\nflush().catch(() => {});",
    "packages/worker/reported.ts": "flush().catch(() => {});",
    "packages/worker/test/helpers.ts": "flush().catch(() => {});",
  });
  try {
    const result = project.check();
    expect(result.code, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      summary: { errors: 0, warnings: 1 },
      findings: [{
        file: "packages/worker/reported.ts",
        rule: "noSilentCatch",
        severity: "warn",
        line: 1,
        column: 1,
      }],
    });
  } finally {
    project.cleanup();
  }
});
