import { resolve } from "node:path";
import { withBiome } from "./biome/session.js";
import { exists, isWithin } from "./paths.js";
import { directoryPaths } from "./project/directory-rules.js";
import { runProjectRules } from "./project/runner.js";
import type { ResolvedSettings } from "./settings.js";
import type { Severity } from "./registry.js";

export interface CheckOptions {
  cwd: string;
  root: string;
  paths: readonly string[];
  fix: boolean;
  settings: ResolvedSettings;
}

export interface Finding {
  /** A rule name, `parse` for a syntax error or `unchecked` for a file Biome skipped. */
  rule: string;
  severity: Severity;
  message: string;
  file: string;
  line?: number;
  column?: number;
}

export interface CheckReport {
  summary: { errors: number; warnings: number };
  findings: Finding[];
}

async function checkTargets({ cwd, root, paths }: CheckOptions) {
  const targets = [...new Set(paths.length ? paths.map((path) => resolve(cwd, path)) : [root])];
  for (const path of targets) {
    if (!isWithin(root, path)) throw new Error(`Check path is outside the project: ${path}`);
    if (!(await exists(path))) throw new Error(`Check path does not exist: ${path}`);
  }
  return targets;
}

export async function runCheck(options: CheckOptions): Promise<CheckReport> {
  const targets = await checkTargets(options);
  const { native, selected, covered } = await withBiome(options, async (biome) => {
    const selection = await biome.cover(targets);
    const native = await biome.lint(selection);
    const selected = selection.files;
    // A verdict on a folder needs every covered file in it, not only the selected ones.
    const related = options.paths.length ? await directoryPaths(options, selected) : [];
    const covered = related.length
      ? [...new Set([...selected, ...(await biome.cover(related)).files])].sort()
      : selected;
    return { native, selected, covered };
  });
  const findings = [...native, ...await runProjectRules(options, selected, covered, native)];
  const unique = [...new Map(findings.map((finding) => [JSON.stringify(finding), finding])).values()];
  unique.sort((a, b) =>
    a.file.localeCompare(b.file) ||
    (a.line ?? 0) - (b.line ?? 0) ||
    (a.column ?? 0) - (b.column ?? 0) ||
    a.rule.localeCompare(b.rule) ||
    a.message.localeCompare(b.message)
  );
  const errors = unique.filter(({ severity }) => severity === "error").length;
  return { summary: { errors, warnings: unique.length - errors }, findings: unique };
}
