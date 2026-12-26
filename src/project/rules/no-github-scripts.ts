import { existsSync, readdirSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { gitIgnores } from "../lib/git-ignores.js";

export function githubScripts(root: string, cwd: string, paths: readonly string[], files: ReadonlySet<string>) {
  const directory = join(root, ".github");
  if (!existsSync(join(root, ".git")) || !existsSync(directory)) return [];
  const targets = paths.length ? paths.map((path) => resolve(cwd, path)) : [root];

  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory() && /\.(?:py|ts|sh)$/iu.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((file) => targets.some((target) => {
      const path = relative(target, file);
      return !isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`);
    }))
    .filter((file) => /\.ts$/iu.test(file) ? files.has(file) : !gitIgnores(root, file));
}

export const githubScriptMessage =
  "Forbidden files in .github: {{files}}. Use native tool features and maintained GitHub Actions instead of repository-owned CI scripts.";
