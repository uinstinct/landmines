#!/usr/bin/env node
import { requireSupportedNode } from "./biome.js";
import { parseArgs } from "node:util";
import { runCheck } from "./check.js";
import { findProjectRoot, loadSettings } from "./load-settings.js";

async function main() {
  requireSupportedNode();
  const [command, ...args] = process.argv.slice(2);
  if (command !== "check") throw new Error("Usage: landmines check [paths] [--json] [--fix]");

  const { values, positionals: paths } = parseArgs({
    args,
    options: { json: { type: "boolean" }, fix: { type: "boolean" } },
    allowPositionals: true,
  });

  const cwd = process.cwd();
  const root = await findProjectRoot(cwd);
  const settings = await loadSettings(root);
  const report = await runCheck({ cwd, root, paths, fix: values.fix ?? false, settings });

  if (values.json) {
    console.log(JSON.stringify(report));
  } else {
    for (const finding of report.findings) {
      const location = [finding.file, finding.line, finding.column].filter((part) => part !== undefined);
      console.log(`${location.join(":")} ${finding.severity} ${finding.rule} ${finding.message}`);
    }
    console.log(`${report.summary.errors} errors, ${report.summary.warnings} warnings`);
  }
  process.exitCode = report.summary.errors > 0 ? 1 : 0;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
});
