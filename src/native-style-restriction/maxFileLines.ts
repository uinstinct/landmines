import { ast, defineRule, type TriviaPiece } from "@biomejs/runtime/plugin";
import { absoluteFile, allowance, projectFile, editorRule, reporter, roots, type NativeSetting } from "./support.js";

export function configure(setting: NativeSetting) {
  const report = reporter("maxFileLines", setting);
  return defineRule({
    query: ast(...roots),
    run(root, { filePath }) {
      const path = projectFile(filePath, setting);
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
      const max = setting.options.max ?? 500;
      const entry = allowance(absoluteFile(filePath, setting), setting.options);
      if (!entry) {
        if (count > max) report(root, `This file has ${count} lines (limit ${max}). Split it by responsibility.`);
        return;
      }
      const [key, allowed] = entry;
      if (count > allowed) {
        report(root, `This file grew to ${count} lines; its allowlist entry ${key} permits ${allowed}. Split the file instead of raising the entry.`);
      } else if (count <= max) {
        report(root, `This file has ${count} lines, within the ${max} limit; remove its max-file-lines allowlist entry ${key}.`);
      }
    },
  });
}

export const maxFileLines = editorRule("maxFileLines", "warn", configure);
