import { runProjectRules } from "./project/runner.js";
import { runBiome } from "./biome.js";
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

export async function runCheck(options: CheckOptions): Promise<CheckReport> {
  const biome = await runBiome(options);
  const findings = [...biome.findings, ...await runProjectRules(options, biome.files, biome.findings)];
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
