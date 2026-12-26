import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = mkdtempSync(join(tmpdir(), "landmines-pack-"));
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const biomeVersion = process.argv[2] ?? "2.6.12";

function run(command, args, cwd, expectedStatus = 0) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", timeout: 120_000 });
  if (result.error) throw result.error;
  assert.equal(result.status, expectedStatus, result.stderr || result.stdout);
  return result.stdout;
}

try {
  const [pack] = JSON.parse(run(npm, ["pack", "--json", "--pack-destination", root], process.cwd()));
  writeFileSync(join(root, "package.json"), '{"private":true,"type":"module"}\n');
  run(npm, ["install", "--no-audit", "--no-fund", join(root, pack.filename), `@biomejs/biome@${biomeVersion}`], root);

  const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
  for (const [path, metadata] of Object.entries(lock.packages)) {
    const name = metadata.name ?? path.split("node_modules/").at(-1);
    assert.doesNotMatch(name, /^(?:oxlint(?:-tsgolint)?|@oxlint\/.*|@interfere\/landmines)$/u);
  }

  writeFileSync(join(root, "sample.test.js"), `
import { test } from "vitest";
test("waits", async () => { await new Promise(resolve => setTimeout(resolve, 100)); });
`);
  writeFileSync(join(root, "sample.js"), `Promise.reject(new Error("failure")).catch(() => {});\n`);
  const report = JSON.parse(run(npm, ["exec", "--offline", "--", "landmines", "check", "--json"], root, 1));
  assert.deepEqual(
    report.findings.map(({ rule, severity, file }) => [rule, severity, file]).sort(),
    [
      ["noFixedSleep", "error", "sample.test.js"],
      ["noSilentCatch", "error", "sample.js"],
    ],
  );
  assert.deepEqual(report.summary, { errors: 2, warnings: 0 });
  console.log(`Packed CLI passed with Biome ${lock.packages["node_modules/@biomejs/biome"].version} and no Oxlint dependency.`);
} finally {
  rmSync(root, { force: true, recursive: true });
}
