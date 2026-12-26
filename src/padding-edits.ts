import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";
import type { Finding } from "./check.js";

const editData = z.object({ gap: z.string().regex(/^\s*$/u), suffix: z.string() });

export async function applyPaddingEdits(root: string, findings: Finding[]) {
  const byFile = new Map<string, Finding[]>();
  for (const finding of findings) {
    if (finding.rule !== "paddingBetweenStatements") continue;
    const edits = byFile.get(finding.file) ?? [];
    edits.push(finding);
    byFile.set(finding.file, edits);
  }

  for (const [file, findings] of byFile) {
    const path = resolve(root, file);
    const source = await readFile(path, "utf8");
    const lines = [0, ...Array.from(source.matchAll(/\r\n|[\r\n]/gu), (match) => match.index + match[0].length)];
    const edits = findings.map(({ line, column, message }) => {
      const { gap, suffix } = editData.parse(JSON.parse(message));
      if (!line || !column || line > lines.length) throw new Error(`Invalid padding location in ${file}`);
      const lineStart = lines[line - 1];
      const prefix = Array.from(source.slice(lineStart, lines[line])).slice(0, column - 1).join("");
      const anchor = lineStart + prefix.length;
      const end = anchor - suffix.length;
      const start = end - gap.length;

      if (start < 0 || source.slice(start, anchor) !== gap + suffix) {
        throw new Error(`Source changed while computing padding in ${file}`);
      }
      const indentStart = Math.max(source.lastIndexOf("\n", end - 1), source.lastIndexOf("\r", end - 1)) + 1;
      const indent = /^[\t ]*/u.exec(source.slice(indentStart, end))![0];
      const newline = gap.includes("\r\n") ? "\r\n" : "\n";
      return { start, end, text: newline + newline + indent };
    }).sort((left, right) => right.start - left.start);

    let updated = source;
    let lastStart = source.length;
    for (const { start, end, text } of edits) {
      if (end > lastStart) throw new Error(`Overlapping padding edits in ${file}`);
      updated = updated.slice(0, start) + text + updated.slice(end);
      lastStart = start;
    }
    if (updated !== source) await writeFile(path, updated);
  }
}
