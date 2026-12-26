import { readFileSync, writeFileSync } from "node:fs";
import { ruleNames, ruleRegistry } from "../dist/index.mjs";

const start = "<!-- BEGIN GENERATED RULE TABLE -->";
const end = "<!-- END GENERATED RULE TABLE -->";
const readme = new URL("../README.md", import.meta.url);
const current = readFileSync(readme, "utf8");
const startAt = current.indexOf(start);
const endAt = current.indexOf(end);
if (startAt < 0 || endAt < startAt) throw new Error("README rule table markers are missing or out of order.");

const table = [
  start,
  "| Upstream | Landmines | Category | Default severity | Engine | Since |",
  "| --- | --- | --- | --- | --- | --- |",
  ...ruleNames.map((name) => {
    const { upstreamName, category, severity, kind, since } = ruleRegistry[name];
    return `| \`${upstreamName}\` | \`${name}\` | ${category} | ${severity} | ${kind} | ${since} |`;
  }),
  end,
].join("\n");
const updated = current.slice(0, startAt) + table + current.slice(endAt + end.length);

if (process.argv.includes("--check")) {
  if (updated !== current) {
    console.error("The README rule table is stale. Build the package and run node docs/generate-rule-table.mjs.");
    process.exitCode = 1;
  }
} else {
  writeFileSync(readme, updated);
}
