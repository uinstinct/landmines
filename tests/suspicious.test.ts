import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { Finding } from "../src/check.js";
import { fixture } from "./fixture.js";

type Case = {
  code: string;
  file: string;
  count: number;
  allow?: Record<string, number>;
  appFactories?: { name: string; from: string }[];
  stale?: boolean;
};
const rules = [
  "noClipboardReadText", "noElapsedTimeBound", "noFlakeMasking", "noImportedMutation",
  "noParameterBranch", "noSharedSignal", "noStylingClassAssertion", "noTestDoubles", "noUnsignaledPoll",
];

// Source: @interfere/landmines 0.5.0, packages/landmines/src/rules/*.test.ts. See LICENSE.
test.each(rules)("%s matches its Baseline cases through Check", (rule) => {
  const cases: Case[] = JSON.parse(readFileSync(new URL(`./fixtures/suspicious/${rule}.json`, import.meta.url), "utf8"));
  const groups = new Map<string, Case[]>();
  for (const item of cases) {
    const key = JSON.stringify(item.appFactories ?? []);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  for (const [factories, group] of groups) {
    const rows = group.map((item, index) => ({ ...item, path: `case-${index}/${item.file}` }));
    const allow = Object.assign({}, ...rows.map(({ file, path, allow }) => {
      return Object.fromEntries(Object.entries(allow ?? {}).map(([key, count]) => [
        key === file || key.endsWith(`/${file}`) ? path : `${path.slice(0, path.indexOf("/"))}/${key}`,
        count,
      ]));
    }));
    const appFactories = JSON.parse(factories);
    const options = { ...(Object.keys(allow).length ? { allow } : {}), ...(appFactories.length ? { appFactories } : {}) };
    const setting = Object.keys(options).length ? ["error", options] : "error";
    const project = fixture({
      ...Object.fromEntries(rows.map(({ path, code }) => [path, code])),
      "landmines.config.js": `export default ${JSON.stringify({ presets: [], rules: { [rule]: setting } })};`,
    });
    try {
      const result = project.check();
      expect(result.code, result.stderr || result.stdout).toBe(rows.some(({ count }) => count > 0) ? 1 : 0);
      const { findings }: { findings: Finding[] } = JSON.parse(result.stdout);
      for (const { path, count, code, stale } of rows) {
        const matched = findings.filter(({ file }) => file === path);
        expect.soft(matched, `${path}: ${code}`).toHaveLength(count);
        for (const finding of matched) {
          expect.soft(finding, path).toMatchObject({ rule, severity: "error" });
          expect.soft(finding.line, path).toBeGreaterThan(0);
          expect.soft(finding.column, path).toBeGreaterThan(0);
        }
        if (stale) expect.soft(matched[0]?.message, path).toContain("landmines.config.js");
      }
    } finally {
      project.cleanup();
    }
  }
}, 20_000);
