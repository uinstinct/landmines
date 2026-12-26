import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { expect, test } from "vitest";
import { cli, fixture, withProject } from "./fixture.js";

function leftovers(root: string) {
  const cache = join(root, "node_modules/.cache");
  return existsSync(cache) ? readdirSync(cache) : [];
}

test("a crashing Native Rule fails Check instead of passing", () => {
  withProject({ "input.ts": "work();" }, (project) => {
    const command = project.install();
    writeFileSync(join(dirname(command), "native/noSilentCatch.js"), `
      import { ast, defineRule } from "@biomejs/runtime/plugin";
      export const noSilentCatch = defineRule({ query: ast("JS_MODULE"), run() { throw new Error("rule crashed"); } });
    `);
    const result = project.check({ command });
    expect(result.code, result.stdout).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("rule crashed");
    expect(leftovers(project.root)).toEqual([]);
  });
});

test.each([
  ["2.6.11", /requires Biome >=2\.6\.12 \(found 2\.6\.11\)/],
  ["1.9.4", /requires Biome >=2\.6\.12 \(found 1\.9\.4\)/],
])("Biome %s in the project is a tool failure that says what to upgrade", (version, message) => {
  withProject({
    "input.ts": "work();",
    "package.json": "{}",
    "node_modules/@biomejs/biome/package.json": '{"name":"@biomejs/biome"}',
    // `biome --version` prints exactly this line.
    "node_modules/@biomejs/biome/bin/biome": `console.log("Version: ${version}");`,
  }, (project) => {
    const result = project.check();
    expect(result.code).toBe(2);
    expect(result.stdout).toBe("");
    expect(result.stderr).toMatch(message);
  });
});

test.each(["SIGINT", "SIGTERM"] as const)("%s removes the temporary Biome config and ends Check with that signal", async (signal) => {
  const project = fixture(Object.fromEntries(
    Array.from({ length: 300 }, (_, index) => [`src/${index}.ts`, "work();\n".repeat(200)]),
  ));
  try {
    const child = spawn(process.execPath, [cli, "check", "--json"], { cwd: project.root, stdio: "ignore" });
    const closed = once(child, "close");
    while (!leftovers(project.root).length) await delay(2);
    child.kill(signal);
    expect(await closed).toEqual([null, signal]);
    expect(leftovers(project.root)).toEqual([]);
  } finally {
    project.cleanup();
  }
});
