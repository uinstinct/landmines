import { join, resolve } from "node:path";
import { z } from "zod";
import { biomeConfigExclusions, exists } from "../paths.js";
import { biomeCommand, biomeFailure } from "./command.js";

const record = z.record(z.string(), z.unknown());
export type Config = z.infer<typeof record>;

export function fields(value: unknown): Config {
  return record.safeParse(value).data ?? {};
}

export async function readConfig(binary: string, cwd: string, path: string): Promise<Config> {
  // Let Biome resolve JSONC, package configs and relative extends from their original locations.
  const result = await biomeCommand(binary, cwd, ["inspect", "config", "--colors=off", `--config-path=${path}`]);
  if (result.code !== 0) throw biomeFailure(`could not resolve configuration ${path}`, result);
  // Biome prints notes before and after the object, whose own braces alone are indented by two spaces.
  const content = /^  (\{\}|\{\r?\n[\s\S]*?^  \})\s*$/m.exec(result.stdout)?.[1];
  try {
    return record.parse(JSON.parse(content ?? ""));
  } catch {
    throw new Error(`Biome returned an unreadable resolved configuration for ${path}`);
  }
}

/** Drop settings such as `javascript.linter.enabled`. Turning Biome's linter off must not turn Check off. */
function withoutLanguageLinters(config: Config): Config {
  return Object.fromEntries(Object.entries(config).map(([key, value]) => {
    const { linter, ...rest } = fields(value);
    return [key, linter === undefined ? value : rest];
  }));
}

/** The user's config with its rules and plugins replaced by the given plugins. */
export async function mirrorConfig(original: Config, cwd: string, root: string, plugins: string[]): Promise<Config> {
  const files = fields(original.files);
  const vcs = fields(original.vcs);
  const vcsRoot = typeof vcs.root === "string" ? resolve(cwd, vcs.root) : root;
  const useIgnoreFile = await exists(join(vcsRoot, ".gitignore")) ||
    await exists(join(vcsRoot, ".git/info/exclude"));
  return {
    ...withoutLanguageLinters(original),
    root: true,
    plugins,
    files: {
      ignoreUnknown: true,
      ...files,
      // The scanner must not load the customer's nested configs or plugins.
      // Each selected nested config gets its own plugin-only mirror below.
      includes: [...(Array.isArray(files.includes) ? files.includes : ["**"]), ...biomeConfigExclusions],
    },
    vcs: {
      enabled: useIgnoreFile,
      clientKind: "git",
      useIgnoreFile: true,
      ...vcs,
      root: vcsRoot,
    },
    linter: { ...fields(original.linter), enabled: true, rules: { preset: "none" }, domains: {} },
    overrides: Array.isArray(original.overrides) ? original.overrides.map((override: Config) => {
      const { plugins: _plugins, linter: _linter, ...settings } = override;
      return withoutLanguageLinters(settings);
    }) : [],
  };
}

/** Apply a nested config that extends the root with `"extends": "//"`. */
export function inheritConfig(rootConfig: Config, child: Config): Config {
  const merged = { ...rootConfig, ...child };
  for (const key of Object.keys(child)) {
    if (record.safeParse(child[key]).success && record.safeParse(rootConfig[key]).success) {
      merged[key] = inheritConfig(fields(rootConfig[key]), fields(child[key]));
    }
  }
  if (Array.isArray(rootConfig.overrides) && Array.isArray(child.overrides)) {
    merged.overrides = [...rootConfig.overrides, ...child.overrides];
  }
  return merged;
}
