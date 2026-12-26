import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { parse as parseJsonc } from "jsonc-parser";
import type { CheckOptions, Finding } from "../check.js";
import { biomeConfigFile, isWithin } from "../paths.js";
import { biomeCommand, findBiome, stopBiome } from "./command.js";
import { type Config, fields, inheritConfig, mirrorConfig, readConfig } from "./config.js";
import { applyPaddingEdits } from "./padding-edits.js";
import { writePlugins } from "./plugins.js";
import { readLintReport, readProcessedFiles } from "./report.js";

/** Files that share one resolved Biome config, and the folder Biome runs in for them. */
interface BiomeScope {
  cwd: string;
  config: Config;
  paths: string[];
}

export interface Coverage {
  scopes: readonly BiomeScope[];
  /** Absolute paths of the files Biome covers, in order. The Runner uses the same list. */
  files: readonly string[];
}

export interface BiomeSession {
  /** Find the files under these absolute paths that the project's Biome configs cover. */
  cover(paths: readonly string[]): Promise<Coverage>;
  /** Run the enabled Native Rules, first applying fixes if Check was asked to. */
  lint(coverage: Coverage): Promise<Finding[]>;
}

const lintArgs = ["lint", "--only=plugin", "--colors=off", "--no-errors-on-unmatched"];

function lintPaths(cwd: string, paths: readonly string[]): string[] {
  return paths.map((path) => `./${relative(cwd, path) || "."}`);
}

// Bound argument size on both POSIX and Windows for large repositories.
function* pathBatches(paths: readonly string[]): Generator<string[]> {
  let batch: string[] = [];
  let size = 0;
  for (const path of paths) {
    const bytes = Buffer.byteLength(path) * 2 + 4;
    if (batch.length && size + bytes > 24_000) {
      yield batch;
      batch = [];
      size = 0;
    }
    batch.push(path);
    size += bytes;
  }
  if (batch.length) yield batch;
}

async function groupFiles(binary: string, rootScope: BiomeScope, files: Iterable<string>): Promise<BiomeScope[]> {
  const byDirectory = new Map<string, BiomeScope>([[rootScope.cwd, { ...rootScope, paths: [] }]]);
  const groups = new Set<BiomeScope>();
  for (const file of files) {
    if (!isWithin(rootScope.cwd, file)) throw new Error(`Biome reported a file outside the project: ${file}`);
    let dir = dirname(file);
    const visited: string[] = [];
    while (!byDirectory.has(dir)) {
      const path = await biomeConfigFile(dir);
      if (path) {
        const config = await readConfig(binary, dir, path);
        const source = fields(parseJsonc(await readFile(path, "utf8")));
        const inherited = source.extends === "//"
          ? inheritConfig(rootScope.config, config)
          : config;
        byDirectory.set(dir, { cwd: dir, config: inherited, paths: [] });
        break;
      }
      visited.push(dir);
      dir = dirname(dir);
    }
    const group = byDirectory.get(dir)!;
    for (const directory of visited) byDirectory.set(directory, group);
    group.paths.push(file);
    groups.add(group);
  }
  return [...groups];
}

const endingSignals = ["SIGHUP", "SIGINT", "SIGTERM"] as const;

/** Make a temporary folder and remove it when the returned function runs or a signal ends the process. */
function temporaryFolder(parent: string) {
  const state: { path?: string } = {};
  const remove = () => {
    for (const signal of endingSignals) process.off(signal, end);
    if (state.path) rmSync(state.path, { recursive: true, force: true });
  };
  const end = (signal: NodeJS.Signals) => {
    stopBiome();
    remove();
    // With its listener gone, the signal ends the process with the usual status.
    process.kill(process.pid, signal);
  };
  for (const signal of endingSignals) process.on(signal, end);
  mkdirSync(parent, { recursive: true });
  state.path = mkdtempSync(join(parent, "landmines-"));
  return { path: state.path, remove };
}

/** Run `body` with access to the project's Biome through a temporary config in `node_modules`. */
export async function withBiome<Result>(
  options: CheckOptions,
  body: (biome: BiomeSession) => Promise<Result>,
): Promise<Result> {
  const { root } = options;
  const binary = await findBiome(root);
  const configPath = await biomeConfigFile(root);
  const original = configPath ? await readConfig(binary, root, configPath) : {};
  const temporary = temporaryFolder(join(root, "node_modules", ".cache"));
  const mirror = join(temporary.path, "biome.json");

  const writeMirror = async ({ config, cwd }: Omit<BiomeScope, "paths">, plugins: string[]) => {
    await writeFile(mirror, JSON.stringify(await mirrorConfig(config, cwd, root, plugins)));
  };
  // An absolute config outside a nested cwd is loaded but not applied in Biome 2.6.
  const configArg = (cwd: string) => `--config-path=${relative(cwd, mirror)}`;

  async function processedFiles(scope: BiomeScope) {
    await writeMirror(scope, []);
    const files: string[] = [];
    for (const batch of pathBatches(scope.paths)) {
      files.push(...readProcessedFiles(await biomeCommand(binary, scope.cwd, [
        ...lintArgs, "--verbose", "--skip-parse-errors", "--max-diagnostics=0", configArg(scope.cwd),
        ...lintPaths(scope.cwd, batch),
      ]), scope.cwd));
    }
    return files;
  }

  async function lintBatch(cwd: string, batch: readonly string[], fixPass: boolean) {
    const result = await biomeCommand(binary, cwd, [
      ...lintArgs, "--reporter=json", "--max-diagnostics=none", configArg(cwd), ...lintPaths(cwd, batch),
    ]);
    return readLintReport(result, cwd, options, fixPass);
  }

  const session: BiomeSession = {
    async cover(paths) {
      const rootScope = { cwd: root, config: original, paths: [...paths] };
      // Discover root-admitted files before applying each nested package's settings.
      const admitted = await processedFiles({ ...rootScope, config: { files: original.files, vcs: original.vcs } });
      const scopes: BiomeScope[] = [];
      for (const scope of await groupFiles(binary, rootScope, new Set(admitted))) {
        scopes.push({ ...scope, paths: await processedFiles(scope) });
      }
      return { scopes, files: scopes.flatMap((scope) => scope.paths).sort() };
    },
    async lint({ scopes }) {
      const findings: Finding[] = [];
      for (const { cwd, config, paths } of scopes) {
        const { plugins, writeFixPlugin } = await writePlugins(temporary.path, options, cwd, paths);
        const fixPlugin = options.fix && await writeFixPlugin();
        if (fixPlugin) {
          await writeMirror({ config, cwd }, [fixPlugin]);
          for (const batch of pathBatches(paths)) {
            await applyPaddingEdits(root, (await lintBatch(cwd, batch, true)).paddingEdits);
          }
        }
        await writeMirror({ config, cwd }, plugins);
        for (const batch of pathBatches(paths)) findings.push(...(await lintBatch(cwd, batch, false)).findings);
      }
      return findings;
    },
  };
  try {
    return await body(session);
  } finally {
    temporary.remove();
  }
}
