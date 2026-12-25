import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../dist/cli.mjs", import.meta.url));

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
    check({ cwd = ".", args = ["--json"] }: { cwd?: string; args?: string[] } = {}) {
      const result = spawnSync(process.execPath, [cli, "check", ...args], {
        cwd: join(root, cwd),
        encoding: "utf8",
        timeout: 10_000,
      });
      if (result.error) throw result.error;
      return { code: result.status, stdout: result.stdout, stderr: result.stderr };
    },
    cleanup() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}
