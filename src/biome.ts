import { spawn } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseJsonc } from "jsonc-parser";
import { z } from "zod";
import { applyPaddingEdits } from "./padding-edits.js";
import type { CheckOptions, Finding } from "./check.js";
import { suspiciousPlugins } from "./native/suspicious-plugins.js";
import { correctnessPlugins } from "./native/correctness-plugins.js";
import { type RuleName, ruleRegistry } from "./registry.js";

// Register one built plugin entry per implemented Native Rule.
const nativePlugins: Partial<Record<RuleName, URL>> = {
  ...correctnessPlugins,
  ...suspiciousPlugins,
};

const configurableNativePlugins = {
  maxFileLines: new URL("./native/style-restriction/maxFileLines.js", import.meta.url),
  noInlineHexEncoding: new URL("./native/style-restriction/noInlineHexEncoding.js", import.meta.url),
  noExplicitReturnTypes: new URL("./native/style-restriction/noExplicitReturnTypes.js", import.meta.url),
  noComments: new URL("./native/style-restriction/noComments.js", import.meta.url),
  paddingBetweenStatements: new URL("./native/style-restriction/paddingBetweenStatements.js", import.meta.url),
  testFileNames: new URL("./native/style-restriction/testFileNames.js", import.meta.url),
} satisfies Partial<Record<RuleName, URL>>;

function atLeast(version: string, minimum: readonly number[]): boolean {
  const match = /^(\d+)\.(\d+)\.(\d+)(-[\w.-]+)?(?:\+[\w.-]+)?$/.exec(version);
  if (!match) return false;
  for (const [index, component] of minimum.entries()) {
    const difference = Number(match[index + 1]) - component;
    if (difference !== 0) return difference > 0;
  }
  return match[4] === undefined;
}

export function requireSupportedNode() {
  if (!atLeast(process.versions.node, [22, 18, 0])) {
    throw new Error(`Landmines requires Node >=22.18.0 (found ${process.versions.node})`);
  }
}

type BiomeResult = { code: number; stdout: string; stderr: string };

function biomeCommand(binary: string, cwd: string, args: string[]): Promise<BiomeResult> {
  return new Promise((resolveResult, reject) => {
    const env = { ...process.env };
    delete env.BIOME_CONFIG_PATH;
    const child = spawn(process.execPath, [binary, ...args], { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (data: string) => { stdout += data; });
    child.stderr.setEncoding("utf8").on("data", (data: string) => { stderr += data; });
    child.on("error", reject);
    child.on("close", (code, signal) => {
      if (code === null) reject(new Error(`Biome stopped with signal ${signal}`));
      else resolveResult({ code, stdout, stderr });
    });
  });
}

async function findBiome(root: string): Promise<string> {
  let binary: string;
  try {
    binary = createRequire(join(root, "package.json")).resolve("@biomejs/biome/bin/biome");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "MODULE_NOT_FOUND") throw error;
    try {
      binary = createRequire(import.meta.url).resolve("@biomejs/biome/bin/biome");
    } catch {
      throw new Error("Landmines requires @biomejs/biome >=2.6.12. Install it in your project.");
    }
  }
  const result = await biomeCommand(binary, root, ["--version"]);
  const version = /(?:^|\s)Version:\s*(\S+)/.exec(result.stdout)?.[1];
  if (result.code !== 0 || !version) throw biomeFailure("could not determine its version", result);
  if (!atLeast(version, [2, 6, 12])) {
    throw new Error(`Landmines requires Biome >=2.6.12 (found ${version})`);
  }
  return binary;
}

function biomeFailure(message: string, result: BiomeResult): Error {
  return new Error(`Biome ${message}${result.stderr.trim() ? `\n${result.stderr.trim()}` : ""}`);
}

export function projectRelative(root: string, file: string): string {
  return relative(root, resolve(root, file)).split(sep).join("/");
}

function isWithin(root: string, file: string): boolean {
  const path = relative(root, file);
  return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

async function configFile(dir: string): Promise<string | undefined> {
  for (const name of ["biome.json", "biome.jsonc"]) {
    const path = join(dir, name);
    if (await exists(path)) return path;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch (error) {
    if (!["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
    return false;
  }
}

const record = z.record(z.string(), z.unknown());
type Config = z.infer<typeof record>;

async function readConfig(binary: string, cwd: string, path: string): Promise<Config> {
  // Let Biome resolve JSONC, package configs and relative extends from their original locations.
  const result = await biomeCommand(binary, cwd, ["inspect", "config", "--colors=off", `--config-path=${path}`]);
  if (result.code !== 0) throw biomeFailure(`could not resolve configuration ${path}`, result);
  const content = /(?:^|\n)  (\{[\s\S]*?\n  \}|\{\})\s*$/.exec(result.stdout)?.[1];
  try {
    return record.parse(JSON.parse(content ?? ""));
  } catch {
    throw new Error(`Biome returned an unreadable resolved configuration for ${path}`);
  }
}

function fields(value: unknown): Config {
  return record.safeParse(value).data ?? {};
}

async function mirrorConfig(original: Config, cwd: string, root: string, plugins: string[]): Promise<Config> {
  const files = fields(original.files);
  const vcs = fields(original.vcs);
  const vcsRoot = typeof vcs.root === "string" ? resolve(cwd, vcs.root) : root;
  const useIgnoreFile = await exists(join(vcsRoot, ".gitignore")) ||
    await exists(join(vcsRoot, ".git/info/exclude"));
  return {
    ...original,
    root: true,
    plugins,
    files: {
      ignoreUnknown: true,
      ...files,
      // The scanner must not load the customer's nested configs or plugins.
      // Each selected nested config gets its own plugin-only mirror below.
      includes: [...(Array.isArray(files.includes) ? files.includes : ["**"]), "!!**/biome.json", "!!**/biome.jsonc"],
    },
    vcs: {
      enabled: useIgnoreFile,
      clientKind: "git",
      useIgnoreFile: true,
      ...vcs,
      root: vcsRoot,
    },
    linter: { ...fields(original.linter), rules: { preset: "none" }, domains: {} },
    overrides: Array.isArray(original.overrides) ? original.overrides.map((override: Config) => {
      const { rules: _rules, domains: _domains, ...linter } = fields(override.linter);
      return { ...override, plugins: [], linter };
    }) : [],
  };
}

const point = z.object({ line: z.int(), column: z.int() });
const diagnostics = z.object({
  command: z.literal("lint"),
  summary: z.object({ errors: z.int().nonnegative(), diagnosticsNotPrinted: z.literal(0) }),
  diagnostics: z.array(z.object({
    category: z.string(),
    message: z.string(),
    severity: z.string(),
    location: z.object({ path: z.string(), start: point.nullish() }).nullish(),
  })),
});

function readLintReport(result: BiomeResult, cwd: string, options: CheckOptions, enabled: Set<RuleName>) {
  const findings: Finding[] = [];
  const oversized: string[] = [];
  try {
    const report = diagnostics.parse(JSON.parse(result.stdout));
    if (result.code > 1 || (result.code !== 0 && report.summary.errors === 0)) {
      throw new Error("unexpected exit status");
    }
    for (const diagnostic of report.diagnostics) {
      const { category, location, message, severity } = diagnostic;
      if (category === "plugin" || category === "lint/plugin") {
        const match = /^landmines\/(\w+):\s+([\s\S]+)$/.exec(message);
        const name = match?.[1] as RuleName;
        const setting = options.settings.rules[name];
        if (!match || !setting || !enabled.has(name) || !location) throw new Error(message);
        findings.push({
          rule: name, severity: setting.severity, message: match[2],
          file: projectRelative(options.root, resolve(cwd, location.path)),
          ...position(location.start),
        });
      } else if (category === "parse" && location) {
        findings.push({
          rule: "parse", severity: "error", message,
          file: projectRelative(options.root, resolve(cwd, location.path)),
          ...position(location.start),
        });
      } else if (category === "lint" && location && message.includes("exceeds the configured maximum")) {
        oversized.push(resolve(cwd, location.path));
      } else if (severity === "error" || /^(plugin|internal|fs\/)/.test(category)) {
        throw new Error(message);
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw biomeFailure(`check failed: ${message}`, result);
  }
  return { findings, oversized };
}

function position(start: z.infer<typeof point> | null | undefined) {
  return start && start.line > 0 && start.column > 0 ? { line: start.line, column: start.column } : {};
}

interface BiomeScope {
  cwd: string;
  config: Config;
  paths: string[];
}

export interface BiomeCheck {
  findings: Finding[];
  /** Absolute paths processed by Biome, also used as inputs to the Project Runner. */
  files: string[];
}

const lintArgs = [
  "lint", "--only=plugin", "--colors=off", "--no-errors-on-unmatched",
];

function lintPaths(cwd: string, paths: string[]): string[] {
  return paths.map((path) => `./${relative(cwd, path) || "."}`);
}

async function processedFiles(binary: string, cwd: string, mirror: string, paths: string[]) {
  const result = await biomeCommand(binary, cwd, [
    ...lintArgs, "--verbose", "--skip-parse-errors", "--max-diagnostics=0",
    // An absolute config outside a nested cwd is loaded but not applied in Biome 2.6.
    `--config-path=${relative(cwd, mirror)}`,
    ...lintPaths(cwd, paths),
  ]);
  // In Biome 2.6 the JSON reporter does not serialize the processed file list.
  // Parse the default reporter's list with colors disabled, and verify its count.
  const listing = /(?:^|\n)  i Files processed:\r?\n([\s\S]*?)(?=\r?\n VERBOSE )/.exec(result.stdout);
  const listed = listing?.[1].split(/\r?\n/).flatMap((line) =>
    line.startsWith("  - ") ? [resolve(cwd, line.slice(4))] : []
  );
  const checked = /(?:^|\n)Checked (\d+) files? in /.exec(result.stderr);
  if (result.code !== 0 || !listed || !checked || listed.length < Number(checked[1])) {
    throw biomeFailure("returned an unreadable processed file list", result);
  }
  return listed;
}

function inheritConfig(rootConfig: Config, child: Config): Config {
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

async function groupFiles(binary: string, rootScope: BiomeScope, files: string[]): Promise<BiomeScope[]> {
  const byDirectory = new Map<string, BiomeScope>([[rootScope.cwd, { ...rootScope, paths: [] }]]);
  const groups = new Set<BiomeScope>();
  for (const file of files) {
    if (!isWithin(rootScope.cwd, file)) throw new Error(`Biome reported a file outside the project: ${file}`);
    let dir = dirname(file);
    const visited: string[] = [];
    while (!byDirectory.has(dir)) {
      const path = await configFile(dir);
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

// Bound argument size on both POSIX and Windows for large repositories.
function* pathBatches(paths: string[]): Generator<string[]> {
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

async function testFilePackageRoots(root: string, files: string[]) {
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

export async function runBiome(options: CheckOptions): Promise<BiomeCheck> {
  const { root, cwd } = options;
  const binary = await findBiome(root);
  const targets = [...new Set(options.paths.length ? options.paths.map((path) => resolve(cwd, path)) : [root])];
  for (const path of targets) {
    if (!isWithin(root, path)) throw new Error(`Check path is outside the project: ${path}`);
    if (!(await exists(path))) throw new Error(`Check path does not exist: ${path}`);
  }
  const config = await configFile(root);
  const original = config ? await readConfig(binary, root, config) : {};
  const cache = join(root, "node_modules", ".cache");
  await mkdir(cache, { recursive: true });
  const temporary = await mkdtemp(join(cache, "landmines-"));
  const mirror = join(temporary, "biome.json");
  const enabled = new Set<RuleName>();
  const plugins: string[] = [];
  for (const name of Object.keys(nativePlugins) as RuleName[]) {
    const plugin = nativePlugins[name];
    if (plugin && ruleRegistry[name].kind === "native" && options.settings.rules[name]) {
      enabled.add(name);
      plugins.push(fileURLToPath(plugin));
    }
  }

  const result: BiomeCheck = { findings: [], files: [] };
  try {
    // Use Check’s root and validated options even when Biome runs in a nested scope.
    for (const [index, name] of [...enabled].entries()) {
      const ruleOptions = options.settings.rules[name]!.options;
      const wrapper = join(temporary, `${name}.js`);
      await writeFile(wrapper, `
        import { ${name} as rule } from ${JSON.stringify(plugins[index].replaceAll("\\", "/"))};
        export const ${name} = {
          query: rule.query,
          run(node, context) {
            rule.run(node, {
              ...context,
              landminesRoot: ${JSON.stringify(root.replaceAll("\\", "/"))},
              landminesOptions: ${JSON.stringify(ruleOptions)},
            });
          },
        };
      `);
      plugins[index] = wrapper;
    }
    const writeMirror = async (scope: BiomeScope, plugins: string[]) => {
      await writeFile(mirror, JSON.stringify(await mirrorConfig(scope.config, scope.cwd, root, plugins)));
    };
    const lint = async (scope: BiomeScope, paths: string[]) => {
      const outcome = await biomeCommand(binary, scope.cwd, [
        ...lintArgs, "--reporter=json", "--max-diagnostics=none", `--config-path=${relative(scope.cwd, mirror)}`,
        ...lintPaths(scope.cwd, paths),
      ]);
      return readLintReport(outcome, scope.cwd, options, enabled);
    };

    // Discover root-admitted files before applying each nested package's settings.
    const rootScope = { cwd: root, config: original, paths: targets };
    const discoveryScope = { ...rootScope, config: { files: original.files, vcs: original.vcs } };
    await writeMirror(discoveryScope, []);
    const candidates: string[] = [];
    for (const batch of pathBatches(targets)) {
      candidates.push(...await processedFiles(binary, root, mirror, batch));
    }
    const groups = await groupFiles(binary, rootScope, [...new Set(candidates)]);
    for (const scope of groups) {
      await writeMirror(scope, []);
      const selected: string[] = [];
      for (const batch of pathBatches(scope.paths)) {
        selected.push(...await processedFiles(binary, scope.cwd, mirror, batch));
      }
      const scopePlugins = [...plugins];
      let paddingPlugin: string | undefined;
      for (const [name, entry] of Object.entries(configurableNativePlugins) as [RuleName, URL][]) {
        const setting = options.settings.rules[name];
        if (!setting) continue;
        const packageRoots = name === "testFileNames" ? await testFilePackageRoots(root, selected) : undefined;
        const wrapper = join(temporary, `${name}.mjs`);
        const writePlugin = (path: string, paddingEdits = false) => writeFile(path, [
          `import { configure } from ${JSON.stringify(fileURLToPath(entry).replaceAll("\\", "/"))};`,
          `export const ${name} = configure(${JSON.stringify({ ...setting, root, cwd: scope.cwd, packageRoots, paddingEdits })});`,
        ].join("\n"));
        await writePlugin(wrapper);
        enabled.add(name);
        scopePlugins.push(wrapper);
        if (name === "paddingBetweenStatements" && options.fix) {
          paddingPlugin = join(temporary, "padding", "paddingBetweenStatements.mjs");
          await mkdir(dirname(paddingPlugin), { recursive: true });
          await writePlugin(paddingPlugin, true);
        }
      }
      const oversized = new Set<string>();
      if (options.fix && paddingPlugin) {
        await writeMirror(scope, [paddingPlugin]);
        for (const batch of pathBatches(scope.paths)) {
          const { findings } = await lint(scope, batch);
          await applyPaddingEdits(root, findings);
        }
      }
      await writeMirror(scope, scopePlugins);
      for (const batch of pathBatches(scope.paths)) {
        const report = await lint(scope, batch);
        result.findings.push(...report.findings);
        for (const file of report.oversized) oversized.add(file);
      }
      result.files.push(...selected.filter((file) => !oversized.has(file)));
    }
    result.files.sort();
    return result;
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
