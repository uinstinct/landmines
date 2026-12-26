import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import type { CheckOptions, Finding } from "../check.js";
import { isWithin, matchesAny, projectRelative } from "../paths.js";
import type { RuleName } from "../registry.js";
import { formatMessage, parseProjectSource, scriptFile, visit, type ProjectRule, type Context } from "./compat.js";
import { runDirectoryRules } from "./directory-rules.js";
import { noFixedSleep } from "./rules/no-fixed-sleep.js";
import { maxExportsPerModule } from "./rules/max-exports-per-module.js";
import { noColdImportInTest } from "./rules/no-cold-import-in-test.js";
import { noColdStartInTest } from "./rules/no-cold-start-in-test.js";

import { colocatedTests } from "./rules/colocated-tests.js";
import { declaredTestInputs } from "./test-inputs/declared-inputs.js";
import { packageExports } from "./rules/package-exports.js";
import { packageScripts } from "./rules/package-scripts.js";
import { packageDirectory } from "./lib/test-owner.js";
import { scriptBlocks } from "./scripts.js";
import { githubScripts, githubScriptMessage } from "./rules/no-github-scripts.js";

const projectRules: Partial<Record<RuleName, ProjectRule>> = {
  colocatedTests,
  declaredTestInputs,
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
  /** Every covered file in the folders that the selected files are judged with. */
  covered: readonly string[],
  biomeFindings: readonly Finding[],
): Promise<Finding[]> {
  const enabled = (Object.keys(projectRules) as RuleName[]).flatMap((name) => {
    const setting = options.settings.rules[name];
    return setting ? [{ name, setting, rule: projectRules[name]! }] : [];
  });
  const findings: Finding[] = [];
  const github = options.settings.rules.noGithubScripts;
  if (github) {
    for (const path of githubScripts(options.root, options.cwd, options.paths, new Set(files))) {
      const file = projectRelative(options.root, path);
      if (!matchesAny(file, github.ignore)) {
        findings.push({
          rule: "noGithubScripts",
          severity: github.severity,
          file,
          message: githubScriptMessage.replace("{{files}}", () => file),
        });
      }
    }
  }
  const manifestRules = { packageExports, packageScripts } as const;
  const enabledManifests = (Object.keys(manifestRules) as (keyof typeof manifestRules)[])
    .flatMap((name) => {
      const setting = options.settings.rules[name];
      return setting ? [{ name, rule: manifestRules[name], setting, seen: new Set<string>() }] : [];
    });
  const invalid = new Set(biomeFindings.flatMap(({ rule, file }) =>
    rule === "parse" || rule === "unchecked" ? [file] : []));
  findings.push(...runDirectoryRules(options, files, covered, invalid));
  if (!enabled.length && !enabledManifests.length) return findings;
  for (const filename of files) {
    const file = projectRelative(options.root, filename);
    const manifest = basename(filename) === "package.json";
    if (invalid.has(file) || (!manifest && !scriptFile.test(filename))) continue;

    const ignored = (patterns: readonly string[], target = file) => matchesAny(target, patterns);
    const reportFor = (
      name: RuleName,
      rule: Pick<ProjectRule, "meta">,
      setting: NonNullable<CheckOptions["settings"]["rules"][RuleName]>,
      text = "",
    ): Context["report"] => ({ node, file: target, messageId, data }) => {
      const reportedFile = target
        ? projectRelative(options.root, resolve(options.root, target))
        : file;
      if (ignored(setting.ignore, reportedFile)) return;
      findings.push({
        rule: name,
        severity: setting.severity,
        file: reportedFile,
        message: formatMessage(name, rule.meta, messageId, data),
        ...(node && reportedFile === file && position(text, node.range[0])),
      });
    };

    if (enabledManifests.length) {
      const path = manifest ? filename : join(packageDirectory(dirname(filename)), "package.json");
      const target = projectRelative(options.root, path);
      if (isWithin(options.root, path) && !invalid.has(target)) {
        for (const { rule, name, setting, seen } of enabledManifests) {
          if (seen.has(path) || ignored(setting.ignore) || ignored(setting.ignore, target)) continue;
          seen.add(path);
          if (existsSync(path)) {
            try {
              rule.inspect({
                cwd: options.root, options: [setting.options], report: reportFor(name, rule, setting),
              }, path);
            } catch (error) {
              // Biome has not parsed a manifest that only a selected file leads to.
              if (!(error instanceof SyntaxError)) throw error;
              findings.push({ rule: "parse", severity: "error", file: target, message: error.message });
            }
          }
        }
      }
    }
    if (manifest) continue;
    const applicable = enabled.filter(({ setting }) => !ignored(setting.ignore));
    if (!applicable.length) continue;

    const text = await readFile(filename, "utf8");
    const blocks = /\.(?:vue|svelte|astro)$/iu.test(filename) ? scriptBlocks(filename, text) : [undefined];
    for (const block of blocks) {
      const parsed = parseProjectSource(filename, block?.text ?? text, block);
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
          report: reportFor(name, rule, setting, text),
        }),
      );
      visit(parsed.program, visitors);
    }
  }
  return findings;
}
