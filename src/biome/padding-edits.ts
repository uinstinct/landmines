import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { z } from "zod";

const editData = z.object({ gap: z.string().regex(/^\s*$/u), suffix: z.string() });

export interface PaddingEdit {
  file: string;
  line: number;
  column: number;
  /** The whitespace to replace, which ends where `suffix` starts. */
  gap: string;
  /** Comments and spaces between the gap and the reported statement. */
  suffix: string;
}

export function parsePaddingEdit(place: { file: string; line?: number; column?: number }, data: string): PaddingEdit {
  const { file, line, column } = place;
  if (!line || !column) throw new Error(`Invalid padding location in ${file}`);
  return { file, line, column, ...editData.parse(JSON.parse(data)) };
}

export async function applyPaddingEdits(root: string, paddingEdits: readonly PaddingEdit[]) {
  for (const [file, fileEdits] of Map.groupBy(paddingEdits, ({ file }) => file)) {
    const path = resolve(root, file);
    const source = await readFile(path, "utf8");
    const lines = [0, ...Array.from(source.matchAll(/\r\n|[\r\n]/gu), (match) => match.index + match[0].length)];
    const edits = fileEdits.map(({ line, column, gap, suffix }) => {
      if (line > lines.length) throw new Error(`Invalid padding location in ${file}`);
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
