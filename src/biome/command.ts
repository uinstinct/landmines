import { type ChildProcess, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";
import { atLeast } from "../versions.js";

export type BiomeResult = { code: number; stdout: string; stderr: string };

const running = new Set<ChildProcess>();

export function biomeCommand(binary: string, cwd: string, args: string[]): Promise<BiomeResult> {
  return new Promise((resolveResult, reject) => {
    const env = { ...process.env };
    delete env.BIOME_CONFIG_PATH;
    const child = spawn(process.execPath, [binary, ...args], { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    running.add(child);
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (data: string) => { stdout += data; });
    child.stderr.setEncoding("utf8").on("data", (data: string) => { stderr += data; });
    child.on("error", reject);
    child.on("close", (code, signal) => {
      running.delete(child);
      if (code === null) reject(new Error(`Biome stopped with signal ${signal}`));
      else resolveResult({ code, stdout, stderr });
    });
  });
}

export function stopBiome() {
  for (const child of running) child.kill();
}

export function biomeFailure(message: string, result: BiomeResult): Error {
  return new Error(`Biome ${message}${result.stderr.trim() ? `\n${result.stderr.trim()}` : ""}`);
}

export async function findBiome(root: string): Promise<string> {
  let binary: string;
  try {
    binary = createRequire(join(root, "package.json")).resolve("@biomejs/biome/bin/biome");
  } catch (error) {
    // A broken package.json is a finding for Check to report, so look for Biome beside this package instead.
    const { code = "" } = error as NodeJS.ErrnoException;
    if (!["MODULE_NOT_FOUND", "ERR_INVALID_PACKAGE_CONFIG"].includes(code)) throw error;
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
