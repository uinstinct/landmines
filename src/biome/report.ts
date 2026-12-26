import { resolve } from "node:path";
import { z } from "zod";
import type { CheckOptions, Finding } from "../check.js";
import { settingsFile } from "../load-settings.js";
import { projectRelative } from "../paths.js";
import type { RuleName } from "../registry.js";
import { biomeFailure, type BiomeResult } from "./command.js";
import { type PaddingEdit, parsePaddingEdit } from "./padding-edits.js";

const point = z.object({ line: z.int(), column: z.int() });
const diagnostics = z.object({
  command: z.literal("lint"),
  summary: z.object({ errors: z.int().nonnegative(), diagnosticsNotPrinted: z.literal(0) }),
  diagnostics: z.array(z.object({
    category: z.string(),
    message: z.string(),
    severity: z.string(),
    location: z.object({ path: z.string(), start: point.nullish() }).nullish(),
  })),
});

function position(start: z.infer<typeof point> | null | undefined) {
  return start && start.line > 0 && start.column > 0 ? { line: start.line, column: start.column } : {};
}

/** Read Biome's JSON report. In a fix pass, `paddingEdits` holds the edits its plugin reported in place of findings. */
export function readLintReport(
  result: BiomeResult,
  cwd: string,
  { root, settings }: Pick<CheckOptions, "root" | "settings">,
  fixPass: boolean,
) {
  const findings: Finding[] = [];
  const paddingEdits: PaddingEdit[] = [];
  try {
    const report = diagnostics.parse(JSON.parse(result.stdout));
    if (result.code > 1 || (result.code !== 0 && report.summary.errors === 0)) {
      throw new Error("unexpected exit status");
    }
    for (const { category, location, message, severity } of report.diagnostics) {
      const place = location && {
        file: projectRelative(root, resolve(cwd, location.path)),
        ...position(location.start),
      };
      if (category === "plugin" || category === "lint/plugin") {
        const match = /^landmines\/(\w+):\s+([\s\S]+)$/.exec(message);
        const name = match?.[1] as RuleName;
        const setting = settings.rules[name];
        if (!match || !setting || !place) throw new Error(message);
        if (fixPass) paddingEdits.push(parsePaddingEdit(place, match[2]));
        else findings.push({ rule: name, severity: setting.severity, message: match[2], ...place });
      } else if (category === "parse" && place) {
        // In a CommonJS package Biome rejects `export default` here, though Check has already read the settings.
        if (place.file !== settingsFile) findings.push({ rule: "parse", severity: "error", message, ...place });
      } else if (category === "lint" && place && message.includes("exceeds the configured maximum")) {
        findings.push({
          rule: "unchecked", severity: "error", ...place,
          message: `This file was not checked. ${message.split("\n", 1)[0]} Split the file, raise files.maxSize in the Biome config, or exclude the file there.`,
        });
      } else if (severity === "error" || /^(plugin|internal|fs\/)/.test(category)) {
        throw new Error(message);
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw biomeFailure(`check failed: ${message}`, result);
  }
  return { findings, paddingEdits };
}

/** Read the absolute paths Biome processed from its verbose text output. */
export function readProcessedFiles(result: BiomeResult, cwd: string): string[] {
  // In Biome 2.6 the JSON reporter does not serialize the processed file list.
  // Parse the default reporter's list with colors disabled, and verify its count.
  const listing = /(?:^|\n)  i Files processed:\r?\n([\s\S]*?)(?=\r?\n VERBOSE )/.exec(result.stdout);
  const listed = listing?.[1].split(/\r?\n/).flatMap((line) =>
    line.startsWith("  - ") ? [resolve(cwd, line.slice(4))] : []
  );
  const checked = /(?:^|\n)Checked (\d+) files? in /.exec(result.stderr);
  if (result.code !== 0 || !listed || !checked || listed.length < Number(checked[1])) {
    throw biomeFailure("returned an unreadable processed file list", result);
  }
  return listed;
}
