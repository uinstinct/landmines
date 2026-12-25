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

export async function runCheck(_options: CheckOptions): Promise<CheckReport> {
  return { summary: { errors: 0, warnings: 0 }, findings: [] };
}
