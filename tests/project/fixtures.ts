import { posix } from "node:path";
import { expect } from "vitest";
import type { Finding } from "../../src/check.js";
import type { RuleName } from "../../src/registry.js";
import { fixture } from "../fixture.js";

export function checkRule(
  rule: RuleName,
  files: Record<string, string>,
  options: Record<string, unknown> = {},
  paths = Object.keys(files).filter((file) => /\.[jt]sx?$/u.test(file)),
): Finding[] {
  const manifest = files["package.json"];
  const module = !manifest || JSON.parse(manifest).type === "module";
  const project = fixture({
    ...files,
    "landmines.config.js": `${module ? "export default" : "module.exports ="} { presets: [], rules: { ${rule}: ["error", ${JSON.stringify(options)}] } }`,
  });
  try {
    const result = project.check({ args: ["--json", ...paths] });
    expect(result.stderr).toBe("");
    const report = JSON.parse(result.stdout) as { findings: Finding[] };
    expect(result.code).toBe(report.findings.length ? 1 : 0);
    expect(
      report.findings.every((finding) => finding.rule === rule && finding.severity === "error"),
    ).toBe(true);
    return report.findings;
  } finally {
    project.cleanup();
  }
}

export function checkCases(
  rule: RuleName,
  cases: readonly string[],
  filename: string,
  messages: readonly string[],
  options?: Record<string, unknown>,
  supportingFiles: Record<string, string> = {},
) {
  const files: Record<string, string> = {};
  const paths = cases.map((code, index) => {
    const path = posix.join(String(index), filename);
    for (const [name, content] of Object.entries(supportingFiles)) {
      files[posix.join(String(index), name)] = content;
    }
    files[path] = code;
    return path;
  });
  const findings = checkRule(rule, files, options, paths);
  expect(findings.every(({ file }) => paths.includes(file))).toBe(true);
  for (const [index, file] of paths.entries()) {
    expect(
      findings.filter((finding) => finding.file === file).map(({ message }) => message),
      cases[index],
    ).toEqual(messages.map((message) => expect.stringContaining(message)));
  }
}
