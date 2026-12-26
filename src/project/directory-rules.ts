import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { CheckOptions, Finding } from "../check.js";
import { matchesAny, projectRelative } from "../paths.js";
import type { RuleName } from "../registry.js";
import { type DirectoryRule, formatMessage, scriptFile } from "./compat.js";
import { noPrefixCluster } from "./layout/no-prefix-cluster.js";
import { noScriptsDirectory } from "./layout/no-scripts-directory.js";
import { testDirOnlyCrossFunctional } from "./layout/test-dir-only-cross-functional.js";
import { maxFilesPerDirectory } from "./rules/max-files-per-directory.js";

const directoryRules: Partial<Record<RuleName, DirectoryRule>> = {
  maxFilesPerDirectory,
  noPrefixCluster,
  noScriptsDirectory,
  testDirOnlyCrossFunctional,
};

function enabledRules({ settings }: CheckOptions) {
  return (Object.keys(directoryRules) as RuleName[]).flatMap((name) => {
    const setting = settings.rules[name];
    return setting ? [{ name, setting, rule: directoryRules[name]! }] : [];
  });
}

/** Paths, besides the selected files, that must be covered to judge the folders those files are in. */
export async function directoryPaths(options: CheckOptions, selected: readonly string[]): Promise<string[]> {
  const known = new Set(selected);
  const flat = new Set<string>();
  const paths = new Set<string>();
  for (const { rule } of enabledRules(options)) {
    for (const file of selected) {
      const directory = rule.directoryOf(file, options.root);
      if (directory !== undefined) (rule.recursive ? paths : flat).add(directory);
    }
  }
  for (const directory of flat) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = join(directory, entry.name);
      if (!entry.isDirectory() && scriptFile.test(entry.name) && !known.has(file)) paths.add(file);
    }
  }
  return [...paths];
}

/** Judge each folder that holds a selected file, using every covered file in it. */
export function runDirectoryRules(
  options: CheckOptions,
  selected: readonly string[],
  covered: readonly string[],
  invalid: ReadonlySet<string>,
): Finding[] {
  const { root } = options;
  const findings: Finding[] = [];
  for (const { name, setting, rule } of enabledRules(options)) {
    const eligible = (files: readonly string[]) =>
      files.filter((file) => !matchesAny(projectRelative(root, file), setting.ignore));
    const byDirectory = (files: readonly string[]) => Map.groupBy(files, (file) => rule.directoryOf(file, root));
    const siblings = byDirectory(eligible(covered));
    for (const [directory, files] of byDirectory(eligible(selected))) {
      if (directory === undefined) continue;
      rule.inspect({
        cwd: root,
        options: [setting.options],
        directory,
        files: siblings.get(directory) ?? [],
        selected: files.filter((file) => scriptFile.test(file) && !invalid.has(projectRelative(root, file))),
        report: ({ file, messageId, data }) => {
          findings.push({
            rule: name,
            severity: setting.severity,
            file: projectRelative(root, file),
            line: 1,
            column: 1,
            message: formatMessage(name, rule.meta, messageId, data),
          });
        },
      });
    }
  }
  return findings;
}
