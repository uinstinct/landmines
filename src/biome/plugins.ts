import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { CheckOptions } from "../check.js";
import type { CheckSetting } from "../native/helpers/rule-support.js";
import { exists, projectRelative } from "../paths.js";
import { type RuleName, ruleNames, ruleRegistry } from "../registry.js";

const folders = {
  correctness: "",
  suspicious: "suspicious/",
  pedantic: "style-restriction/",
  style: "style-restriction/",
  restriction: "style-restriction/",
} as const;

function pluginFile(name: RuleName): string {
  return fileURLToPath(new URL(`./native/${folders[ruleRegistry[name].category]}${name}.js`, import.meta.url));
}

const forwardSlashes = (path: string) => path.replaceAll("\\", "/");

/** Write a plugin that hands Check's validated setting to a Native Rule before loading it. */
async function writeWrapper(directory: string, name: RuleName, setting: CheckSetting): Promise<string> {
  const path = join(directory, `${name}.js`);
  await mkdir(directory, { recursive: true });
  await writeFile(path, [
    `globalThis.landminesSetting = ${JSON.stringify(setting)};`,
    `export const { ${name} } = await import(${JSON.stringify(forwardSlashes(pluginFile(name)))});`,
  ].join("\n"));
  return path;
}

async function testFilePackageRoots(root: string, files: readonly string[]) {
  const candidates = new Set<string>();
  for (const file of files) {
    if (!/(?:^|\/)(?:tests|__tests__)\//u.test(projectRelative(root, file))) continue;
    for (let directory = dirname(file); directory !== root; directory = dirname(directory)) {
      candidates.add(directory);
    }
  }
  const packages: string[] = [];
  for (const directory of candidates) {
    if (await exists(join(directory, "package.json"))) packages.push(projectRelative(root, directory));
  }
  return packages.sort((left, right) => right.length - left.length);
}

/** Write the plugins for every enabled Native Rule, for a Biome run over `files` in `cwd`. */
export async function writePlugins(
  directory: string,
  { root, settings }: Pick<CheckOptions, "root" | "settings">,
  cwd: string,
  files: readonly string[],
) {
  const base = { root: forwardSlashes(root), cwd: forwardSlashes(cwd) };
  const plugins: string[] = [];
  for (const name of ruleNames) {
    const setting = settings.rules[name];
    if (!setting || ruleRegistry[name].kind !== "native") continue;
    plugins.push(await writeWrapper(directory, name, {
      ...base,
      severity: setting.severity,
      options: setting.options,
      ...(name === "testFileNames" && { packageRoots: await testFilePackageRoots(root, files) }),
    }));
  }
  const padding = settings.rules.paddingBetweenStatements;
  return {
    plugins,
    /** The only rule with a fix, reporting its edits as data. */
    writeFixPlugin: async () => padding && writeWrapper(join(directory, "fix"), "paddingBetweenStatements", {
      ...base, severity: padding.severity, options: padding.options, paddingEdits: true,
    }),
  };
}
