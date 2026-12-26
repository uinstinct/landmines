import { ast, defineRule, type TriviaPiece } from "@biomejs/runtime/plugin";
import { roots } from "../helpers/syntax.js";
import { ruleSupport } from "../helpers/rule-support.js";

const rule = ruleSupport("maxFileLines", "warn");

export const maxFileLines = defineRule({
  query: ast(...roots),
  run(root, { filePath }) {
    const path = rule.projectFile(filePath);
    const segments = path.split("/");
    const basename = segments.pop()!;
    if (!/\.[cm]?[jt]sx?$/u.test(basename) || /\.d\.[cm]?ts$/u.test(basename) ||
        /\.(?:test|e2e|test-utils|fixture)\.[cm]?[jt]sx?$/u.test(basename) ||
        /(?:^|[.-])generated(?:[.-]|$)/u.test(basename) ||
        segments.some((part) => /^(?:test|tests|__tests__|e2e|generated|__generated__)$/u.test(part))) return;

    const triviaText = (trivia: readonly TriviaPiece[]) => trivia.map(({ text }) => text).join("");
    const text = triviaText(root.leadingTrivia()) + root.text + triviaText(root.trailingTrivia());
    const lines = text.split("\n");
    if (/@generated|DO NOT EDIT/u.test(lines.slice(0, 5).join("\n"))) return;

    const count = lines.length - Number(text.endsWith("\n"));
    const max = rule.options.max ?? 500;
    const entry = rule.allowance(filePath);
    if (!entry) {
      if (count > max) rule.report(root, `This file has ${count} lines (limit ${max}). Split it by responsibility.`);
      return;
    }
    const [key, allowed] = entry;
    if (count > allowed) {
      rule.report(root, `This file grew to ${count} lines; its allowlist entry ${key} permits ${allowed}. Split the file instead of raising the entry.`);
    } else if (count <= max) {
      rule.report(root, `This file has ${count} lines, within the ${max} limit; remove its maxFileLines allowlist entry ${key}.`);
    }
  },
});
