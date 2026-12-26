import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { biomeConfigFile, exists } from "./paths.js";
import { resolveSettings, SettingsError } from "./settings.js";

export const settingsFile = "landmines.config.js";

export async function findProjectRoot(cwd: string): Promise<string> {
  const start = resolve(cwd);
  let settingsRoot: string | undefined;
  let biomeRoot: string | undefined;
  let packageRoot: string | undefined;

  for (let dir = start; ; dir = dirname(dir)) {
    if (await exists(join(dir, ".git"))) return dir;
    if (await exists(join(dir, settingsFile))) settingsRoot ??= dir;
    if (await biomeConfigFile(dir)) biomeRoot = dir;
    if (!packageRoot && await exists(join(dir, "package.json"))) packageRoot = dir;
    if (dir === dirname(dir)) return settingsRoot ?? biomeRoot ?? packageRoot ?? start;
  }
}

/**
 * Import a settings file as an ES module with a `module` object in scope.
 * Biome's plugin engine reads it the same way, so `export default` and
 * `module.exports` both work whatever the package's own module type is.
 */
async function importSettings(file: string): Promise<unknown> {
  const url = pathToFileURL(file).href;
  // Answering for this file directly also keeps a broken package.json from stopping Check.
  const hooks = registerHooks({
    resolve: (specifier, context, next) =>
      specifier === url ? { url, format: "module", shortCircuit: true } : next(specifier, context),
    load: (target, context, next) =>
      target === url ? { format: "module", source: readFileSync(file), shortCircuit: true } : next(target, context),
  });
  const host = globalThis as { module?: { exports?: unknown } };
  const module: { exports?: unknown } = {};
  host.module = module;
  try {
    return (await import(url)).default ?? module.exports;
  } finally {
    delete host.module;
    hooks.deregister();
  }
}

export async function loadSettings(root: string) {
  const file = resolve(root, settingsFile);
  if (!(await exists(file))) return resolveSettings();

  try {
    const config = await importSettings(file);
    if (config === undefined) throw new SettingsError("Expected a default export");
    return resolveSettings(config);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new SettingsError(`${file}: ${message}`, { cause: error });
  }
}
