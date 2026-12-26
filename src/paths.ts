import { access } from "node:fs/promises";
import { isAbsolute, join, matchesGlob, relative, resolve, sep } from "node:path";

export async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (error) {
    if (!["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
    return false;
  }
}

export function projectRelative(root: string, file: string): string {
  return relative(root, resolve(root, file)).split(sep).join("/");
}

export function isWithin(root: string, file: string): boolean {
  const path = relative(root, file);
  return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

// In Biome's own order of precedence.
const biomeConfigNames = ["biome.json", "biome.jsonc", ".biome.json", ".biome.jsonc"];
export const biomeConfigExclusions = biomeConfigNames.map((name) => `!!**/${name}`);

export async function biomeConfigFile(directory: string): Promise<string | undefined> {
  for (const name of biomeConfigNames) {
    const path = join(directory, name);
    if (await exists(path)) return path;
  }
}

/** Match a project-relative path against settings patterns, including files and folders that start with a dot. */
export function matchesAny(path: string, patterns: readonly string[]): boolean {
  // matchesGlob never matches a leading dot with a wildcard and has no option for it.
  // A dot has no special meaning in a pattern, so an ordinary character can stand in for it.
  const undotted = (text: string) => text.replace(/^\.\//u, "").replace(/(?<!\.)\.(?!\.)/gu, "\uE000");
  return patterns.some((pattern) => matchesGlob(undotted(path), undotted(pattern)));
}
