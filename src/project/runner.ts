import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, matchesGlob, relative, resolve, sep } from "node:path";
import { projectRelative } from "../biome.js";
import type { CheckOptions, Finding } from "../check.js";
import type { RuleName } from "../registry.js";
import { parseProjectSource, visit, type ProjectRule, type Context } from "./compat.js";
import { noFixedSleep } from "./rules/no-fixed-sleep.js";
import { maxExportsPerModule } from "./rules/max-exports-per-module.js";
import { noColdImportInTest } from "./rules/no-cold-import-in-test.js";
import { noColdStartInTest } from "./rules/no-cold-start-in-test.js";

import { colocatedTests } from "./rules/colocated-tests.js";
import { declaredTestInputs } from "./test-inputs/declared-inputs.js";
import { maxFilesPerDirectory } from "./rules/max-files-per-directory.js";
import { noPrefixCluster } from "./layout/no-prefix-cluster.js";
import { noScriptsDirectory } from "./layout/no-scripts-directory.js";
import { packageExports } from "./rules/package-exports.js";
import { packageScripts } from "./rules/package-scripts.js";
import { testDirOnlyCrossFunctional } from "./layout/test-dir-only-cross-functional.js";
import { packageDirectory } from "./lib/test-owner.js";
import { githubScripts, githubScriptMessage } from "./rules/no-github-scripts.js";

const projectRules: Partial<Record<RuleName, ProjectRule>> = {
  colocatedTests,
  declaredTestInputs,
  maxFilesPerDirectory,
  noPrefixCluster,
  noScriptsDirectory,
  testDirOnlyCrossFunctional,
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
  const findings: Finding[] = [];
  const github = options.settings.rules.noGithubScripts;
  if (github) {
    for (const path of githubScripts(options.root, options.cwd, options.paths, new Set(files))) {
      const file = projectRelative(options.root, path);
      if (!github.ignore.some((pattern) => matchesGlob(file, pattern))) {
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
  if (!enabled.length && !enabledManifests.length) return findings;
  const invalid = new Set(
    biomeFindings.filter(({ rule }) => rule === "parse").map(({ file }) => file),
  );
  const eligibleFiles = new Map(enabled.map(({ name, setting }) => [
    name,
    files.filter((filename) => {
      const file = projectRelative(options.root, filename);
      return !invalid.has(file) && !setting.ignore.some((pattern) => matchesGlob(file, pattern));
    }),
  ]));
  for (const filename of files) {
    const file = projectRelative(options.root, filename);
    const manifest = basename(filename) === "package.json";
    if (invalid.has(file) || (!manifest && !/\.[cm]?[jt]sx?$/iu.test(filename))) continue;

    const ignored = (patterns: readonly string[], target = file) =>
      patterns.some((pattern) => matchesGlob(target, pattern));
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
    };

    if (enabledManifests.length) {
      const path = manifest ? filename : join(packageDirectory(dirname(filename)), "package.json");
      const target = relative(options.root, path);
      if (!isAbsolute(target) && !target.startsWith(`..${sep}`) && !invalid.has(projectRelative(options.root, path))) {
        for (const { rule, name, setting, seen } of enabledManifests) {
          if (seen.has(path) || ignored(setting.ignore) ||
              ignored(setting.ignore, projectRelative(options.root, path))) continue;
          seen.add(path);
          if (existsSync(path)) {
            rule.inspect({
              cwd: options.root, options: [setting.options], report: reportFor(name, rule, setting),
            }, path);
          }
        }
      }
    }
    if (manifest) continue;
    const applicable = enabled.filter(({ setting }) => !ignored(setting.ignore));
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
        files: eligibleFiles.get(name)!,
        report: reportFor(name, rule, setting, text),
      }),
    );
    visit(parsed.program, visitors);
  }
  return findings;
}
