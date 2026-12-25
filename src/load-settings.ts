import { stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { resolveSettings, SettingsError } from "./settings.js";

const configName = "landmines.config.js";

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

export async function findProjectRoot(cwd: string): Promise<string> {
  const start = resolve(cwd);
  let settingsRoot: string | undefined;
  let biomeRoot: string | undefined;
  let packageRoot: string | undefined;

  for (let dir = start; ; dir = dirname(dir)) {
    if (await exists(join(dir, ".git"))) return dir;
    if (await exists(join(dir, configName))) settingsRoot ??= dir;
    if (await exists(join(dir, "biome.json")) || await exists(join(dir, "biome.jsonc"))) biomeRoot = dir;
    if (!packageRoot && await exists(join(dir, "package.json"))) packageRoot = dir;
    if (dir === dirname(dir)) return settingsRoot ?? biomeRoot ?? packageRoot ?? start;
  }
}

export async function loadSettings(root: string) {
  const file = resolve(root, configName);
  if (!(await exists(file))) return resolveSettings();

  try {
    const config = await import(pathToFileURL(file).href);
    if (config.default === undefined) throw new SettingsError("Expected a default export");
    return resolveSettings(config.default);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new SettingsError(`${file}: ${message}`, { cause: error });
  }
}
