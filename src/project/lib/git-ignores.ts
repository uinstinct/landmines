import { readFileSync, statSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

interface IgnoreRule {
  base: string;
  expression: RegExp;
  negated: boolean;
  directoryOnly: boolean;
}

const parsed = new Map<string, { modified: number; rules: IgnoreRule[] }>();

function escapeCharacter(character: string) {
  return /[\\^$.*+?()[\]{}|/]/u.test(character) ? `\\${character}` : character;
}

function globSource(glob: string) {
  let source = "";

  for (let index = 0; index < glob.length; index += 1) {
    const character = glob[index] ?? "";

    if (character === "*" && glob[index + 1] === "*") {
      const segmentStart = index === 0 || glob[index - 1] === "/";
      const next = glob[index + 2];

      if (segmentStart && next === "/") {
        source += "(?:[^/]*/)*";
        index += 2;
      } else if (segmentStart && next === undefined) {
        source += ".*";
        index += 1;
      } else {
        source += "[^/]*";
        index += 1;
      }
    } else if (character === "*") {
      source += "[^/]*";
    } else if (character === "?") {
      source += "[^/]";
    } else if (character === "[" && glob.includes("]", index + 2)) {
      const end = glob.indexOf("]", index + 2);
      const members = glob.slice(index + 1, end);

      source += `[${members.startsWith("!") ? `^${members.slice(1)}` : members}]`;
      index = end;
    } else if (character === "\\" && index + 1 < glob.length) {
      source += escapeCharacter(glob[index + 1] ?? "");
      index += 1;
    } else {
      source += escapeCharacter(character);
    }
  }

  return source;
}

function compile(pattern: string, base: string) {
  let text = pattern.trimEnd();

  if (text === "" || text.startsWith("#")) {
    return;
  }

  const negated = text.startsWith("!");

  if (negated) {
    text = text.slice(1);
  }

  const directoryOnly = text.endsWith("/");

  text = text.replace(/\/+$/u, "");

  const anchored = text.includes("/");

  text = text.replace(/^\//u, "");

  if (text === "") {
    return;
  }

  try {
    const expression = new RegExp(
      `^${anchored ? "" : "(?:.*/)?"}${globSource(text)}$`,
      "u",
    );

    return { base, expression, negated, directoryOnly };
  } catch {
    return;
  }
}

function rulesIn(file: string) {
  const modified = statSync(file, { throwIfNoEntry: false })?.mtimeMs;

  if (modified === undefined) {
    return [];
  }

  const cached = parsed.get(file);

  if (cached?.modified === modified) {
    return cached.rules;
  }

  const base = dirname(file);
  const rules = readFileSync(file, "utf8").split(/\r?\n/u).flatMap(
    (pattern) => compile(pattern, base) ?? [],
  );

  parsed.set(file, { modified, rules });

  return rules;
}

function matches(rule: IgnoreRule, path: string) {
  const parts = relative(rule.base, path).split(sep);

  if (parts[0] === "" || parts[0] === "..") {
    return false;
  }

  const limit = rule.directoryOnly ? parts.length - 1 : parts.length;

  for (let length = 1; length <= limit; length += 1) {
    if (rule.expression.test(parts.slice(0, length).join("/"))) {
      return true;
    }
  }

  return false;
}

export function gitIgnores(root: string, path: string) {
  const directories = [dirname(path)];
  while (directories.at(-1) !== root) {
    const parent = dirname(directories.at(-1)!);
    if (parent === directories.at(-1)) return false;
    directories.push(parent);
  }

  let ignored = false;
  for (const directory of directories.reverse()) {
    for (const rule of rulesIn(join(directory, ".gitignore"))) {
      if (matches(rule, path)) ignored = !rule.negated;
    }
  }
  return ignored;
}
