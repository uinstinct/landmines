import { readFile } from "node:fs/promises";
import { matchesGlob, resolve } from "node:path";
import { projectRelative } from "../biome.js";
import type { CheckOptions, Finding } from "../check.js";
import type { RuleName } from "../registry.js";
import { parseProjectSource, visit, type ProjectRule } from "./compat.js";
import { noFixedSleep } from "./rules/no-fixed-sleep.js";
import { maxExportsPerModule } from "./rules/max-exports-per-module.js";
import { noColdImportInTest } from "./rules/no-cold-import-in-test.js";
import { noColdStartInTest } from "./rules/no-cold-start-in-test.js";

const projectRules: Partial<Record<RuleName, ProjectRule>> = {
  maxExportsPerModule,
  noColdImportInTest,
  noColdStartInTest,
  noFixedSleep,
};

function position(text: string, start: number) {
  const lines = text.slice(0, start).split(/\r\n|[\n\r\u2028\u2029]/u);
  return { line: lines.length, column: lines.at(-1)!.length + 1 };
}

export async function runProjectRules(
  options: CheckOptions,
  files: readonly string[],
  biomeFindings: readonly Finding[],
): Promise<Finding[]> {
  const enabled = (Object.keys(projectRules) as RuleName[]).flatMap((name) => {
    const setting = options.settings.rules[name];
    return setting ? [{ name, setting, rule: projectRules[name]! }] : [];
  });
  if (!enabled.length) return [];

  const findings: Finding[] = [];
  const invalid = new Set(
    biomeFindings.filter(({ rule }) => rule === "parse").map(({ file }) => file),
  );
  for (const filename of files) {
    const file = projectRelative(options.root, filename);
    if (invalid.has(file) || !/\.[cm]?[jt]sx?$/iu.test(filename)) continue;
    const applicable = enabled.filter(
      ({ setting }) => !setting.ignore.some((pattern) => matchesGlob(file, pattern)),
    );
    if (!applicable.length) continue;

    const text = await readFile(filename, "utf8");
    const parsed = parseProjectSource(filename, text);
    if (parsed.errors) {
      for (const error of parsed.errors) {
        findings.push({
          rule: "parse",
          severity: "error",
          file,
          message: error.message,
          ...(error.labels[0] && position(text, error.labels[0].start)),
        });
      }
      continue;
    }

    const visitors = applicable.map(({ rule, name, setting }) =>
      rule.create({
        cwd: options.root,
        filename,
        physicalFilename: filename,
        sourceCode: parsed.sourceCode,
        options: [setting.options],
        files,
        report({ node, file: target, messageId, data }) {
          const reportedFile = target
            ? projectRelative(options.root, resolve(options.root, target))
            : file;
          if (setting.ignore.some((pattern) => matchesGlob(reportedFile, pattern))) return;
          const template = rule.meta.messages[messageId];
          if (template === undefined)
            throw new Error(`Unknown message "${messageId}" in rule ${name}`);
          const message = template.replace(/\{\{(\w+)\}\}/gu, (match, key) => data?.[key] ?? match);
          findings.push({
            rule: name,
            severity: setting.severity,
            file: reportedFile,
            message,
            ...(node && reportedFile === file && position(text, node.range[0])),
          });
        },
      }),
    );
    visit(parsed.program, visitors);
  }
  return findings;
}
