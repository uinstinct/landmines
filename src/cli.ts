#!/usr/bin/env node
import { parseArgs } from "node:util";
import { runCheck } from "./check.js";
import { findProjectRoot, loadSettings } from "./load-settings.js";
import { requireSupportedNode } from "./versions.js";

// Only the report may use stdout. Anything a settings file prints goes to stderr.
const writeReport = process.stdout.write.bind(process.stdout);
process.stdout.write = process.stderr.write.bind(process.stderr);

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
    writeReport(`${JSON.stringify(report)}\n`);
  } else {
    for (const finding of report.findings) {
      const location = [finding.file, finding.line, finding.column].filter((part) => part !== undefined);
      writeReport(`${location.join(":")} ${finding.severity} ${finding.rule} ${finding.message}\n`);
    }
    writeReport(`${report.summary.errors} errors, ${report.summary.warnings} warnings\n`);
  }
  process.exitCode = report.summary.errors > 0 ? 1 : 0;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
});
