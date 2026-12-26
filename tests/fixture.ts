import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../dist", import.meta.url));
const dependencies = fileURLToPath(new URL("../node_modules", import.meta.url));
export const cli = join(dist, "cli.mjs");

export function fixture(files: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), "landmines-"));
  function write(path: string, contents: string) {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, contents);
  }
  for (const [path, contents] of Object.entries(files)) write(path, contents);

  return {
    root,
    write,
    check({ cwd = ".", args = ["--json"], command = cli }: { cwd?: string; args?: string[]; command?: string } = {}) {
      const result = spawnSync(process.execPath, [command, "check", ...args], {
        cwd: join(root, cwd),
        encoding: "utf8",
        timeout: 10_000,
      });
      if (result.error) throw result.error;
      return { code: result.status, stdout: result.stdout, stderr: result.stderr };
    },
    /** Lay out node_modules as npm would, with a copy of the built package a test can alter. */
    install() {
      const target = join(root, "node_modules");
      mkdirSync(target, { recursive: true });
      for (const name of readdirSync(dependencies)) {
        if (!name.startsWith(".")) symlinkSync(join(dependencies, name), join(target, name));
      }
      cpSync(dist, join(target, "biome-plugin-landmines/dist"), { recursive: true });
      return join(target, "biome-plugin-landmines/dist/cli.mjs");
    },
    /** Run the project's own `biome` command, without Check. */
    biome(...args: string[]) {
      const result = spawnSync(process.execPath, [join(dependencies, "@biomejs/biome/bin/biome"), ...args], {
        cwd: root, encoding: "utf8", timeout: 10_000,
      });
      if (result.error) throw result.error;
      return { code: result.status, output: result.stdout + result.stderr };
    },
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}

/** Run a test body against a sample project and always remove the project. */
export function withProject(files: Record<string, string>, body: (project: ReturnType<typeof fixture>) => void) {
  const project = fixture(files);
  try {
    body(project);
  } finally {
    project.cleanup();
  }
}

/** Run Check and return its exit code with each finding as `rule file:line:column`. */
export function verdicts(project: ReturnType<typeof fixture>, ...paths: string[]) {
  const result = project.check({ args: ["--json", ...paths] });
  if (result.code === 2) throw new Error(result.stderr);
  const findings = JSON.parse(result.stdout).findings as {
    rule: string; file: string; message: string; line?: number; column?: number;
  }[];
  return {
    code: result.code,
    findings: findings.map(({ rule, file, line, column }) =>
      `${rule} ${[file, line, column].filter((part) => part !== undefined).join(":")}`),
    messages: findings.map(({ message }) => message),
  };
}
