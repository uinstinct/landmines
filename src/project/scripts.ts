export type ScriptLanguage = "js" | "jsx" | "ts" | "tsx";

export interface ScriptBlock {
  /** The file's text with everything outside this script blanked, so offsets still point into the file. */
  text: string;
  language: ScriptLanguage;
  /** Astro runs its frontmatter as a function body, so `return` is allowed at the top level. */
  allowReturn: boolean;
}

const javascriptType = /^(?:module|(?:text|application)\/(?:javascript|ecmascript|typescript|babel)|ts|tsx|jsx)?$/iu;
const markup = /<!--[\s\S]*?(?:-->|$)|<script\b(?<attributes>(?:"[^"]*"|'[^']*'|[^>"'])*)>/giu;

function attribute(attributes: string, name: string) {
  const match = new RegExp(String.raw`(?:^|\s)${name}\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>/]+))`, "iu").exec(attributes);
  return match?.[1] ?? match?.[2] ?? match?.[3];
}

/** Find the JavaScript and TypeScript in a Vue, Svelte or Astro file. */
export function scriptBlocks(filename: string, source: string): ScriptBlock[] {
  const astro = /\.astro$/iu.test(filename);
  const blocks: ScriptBlock[] = [];
  const blank = (text: string) => text.replace(/[^\r\n\u2028\u2029]/gu, (character) => " ".repeat(character.length));
  const add = (start: number, end: number, language: ScriptLanguage, allowReturn = false) => {
    blocks.push({ text: blank(source.slice(0, start)) + source.slice(start, end), language, allowReturn });
  };

  let from = 0;
  const frontmatter = astro && /^\s*---(?<code>[\s\S]*?)^[ \t]*---/mu.exec(source);
  if (frontmatter) {
    const start = frontmatter[0].indexOf("---") + 3;
    add(start, start + frontmatter.groups!.code.length, "ts", true);
    from = frontmatter[0].length;
  }

  markup.lastIndex = from;
  for (let match = markup.exec(source); match; match = markup.exec(source)) {
    const attributes = match.groups?.attributes;
    if (attributes === undefined || attributes.endsWith("/")) continue;
    const start = match.index + match[0].length;
    const close = source.slice(start).search(/<\/script\s*>/iu);
    const end = close < 0 ? source.length : start + close;
    markup.lastIndex = end;
    if (!javascriptType.test(attribute(attributes, "type") ?? "")) continue;
    const language = attribute(attributes, "lang")?.toLowerCase();
    add(start, end, astro || language === "ts" || language === "typescript" ? "ts" : language === "tsx" ? "tsx" : "jsx");
  }
  return blocks;
}
