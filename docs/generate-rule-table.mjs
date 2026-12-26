import { readFileSync, writeFileSync } from "node:fs";
import { ruleNames, ruleRegistry } from "../dist/index.mjs";

const start = "<!-- BEGIN GENERATED RULE TABLE -->";
const end = "<!-- END GENERATED RULE TABLE -->";
const readme = new URL("../README.md", import.meta.url);
const current = readFileSync(readme, "utf8");
const startAt = current.indexOf(start);
const endAt = current.indexOf(end);
if (startAt < 0 || endAt < startAt) throw new Error("README rule table markers are missing or out of order.");

// Descriptions are plain text, so keep `<prefix>` from being read as an HTML tag.
const escapeCell = (text) => text.replaceAll("<", "&lt;").replaceAll("|", "\\|");
const headings = {
  correctness: "Correctness (recommended)",
  suspicious: "Suspicious (recommended)",
  pedantic: "Pedantic",
  style: "Style",
  restriction: "Restriction",
};
const sections = Object.entries(headings).map(([category, heading]) => {
  const rows = ruleNames
    .filter((name) => ruleRegistry[name].category === category)
    .map((name) => {
      const { description, severity, kind } = ruleRegistry[name];
      return `| \`${name}\` | ${escapeCell(description)} | ${severity} | ${kind} |`;
    });
  return [`### ${heading}`, "", "| Rule | What it asks for | Severity | Engine |", "| --- | --- | --- | --- |", ...rows].join("\n");
});
const table = [start, ...sections, end].join("\n\n");
const updated = current.slice(0, startAt) + table + current.slice(endAt + end.length);

if (process.argv.includes("--check")) {
  if (updated !== current) {
    console.error("The README rule table is stale. Build the package and run node docs/generate-rule-table.mjs.");
    process.exitCode = 1;
  }
} else {
  writeFileSync(readme, updated);
}
