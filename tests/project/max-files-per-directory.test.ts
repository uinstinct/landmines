import { basename, dirname } from "node:path";
import { expect, test } from "vitest";
import { checkRule } from "./fixtures.js";

function run(
  _rule: string,
  files: Record<string, string>,
  options = {},
  ignorePatterns?: string[],
) {
  const vcs = ".gitignore" in files;
  return checkRule("maxFilesPerDirectory", {
    ...files,
    ...(vcs && { ".git/HEAD": "ref: refs/heads/main" }),
    "biome.json": JSON.stringify({
      vcs: vcs ? { enabled: true, clientKind: "git", useIgnoreFile: true } : undefined,
      files: { includes: ["**", "!landmines.config.js", ...(ignorePatterns ?? []).map((pattern) => "!" + pattern)] },
    }),
  }, options, []).map(({ file, message }) => ({ filename: file, message }));
}

function modules(count: number, prefix = "module") {
  return Object.fromEntries(
    Array.from({ length: count }, (_, index) => [
      `${prefix}-${index}.ts`,
      "export const value = 1;\n",
    ]),
  );
}

test("max-files-per-directory reports a flat directory once", () => {
  const diagnostics = run("max-files-per-directory", modules(21));

  expect(diagnostics).toHaveLength(1);
  expect(diagnostics[0]?.message).toContain("holds 21 source files");
});

test("max-files-per-directory accepts a clean directory and one split by subdirectory", () => {
  expect(run("max-files-per-directory", modules(20))).toStrictEqual([]);

  expect(
    run("max-files-per-directory", {
      ...modules(15, "a/module"),
      ...modules(15, "b/module"),
    }),
  ).toStrictEqual([]);
});

test("max-files-per-directory ignores tests, generated files and declaration files", () => {
  const extras = {
    ...Object.fromEntries(
      Array.from({ length: 30 }, (_, index) => [
        `case-${index}.test.ts`,
        "export const value = 1;\n",
      ]),
    ),
    "schema.generated.ts": "export const value = 1;\n",
    "types.d.ts": "export type Value = 1;\n",
    "types.d.mts": "export type Value = 1;\n",
    "types.d.cts": "export type Value = 1;\n",
  };

  expect(
    run("max-files-per-directory", { ...modules(20), ...extras }),
  ).toStrictEqual([]);
});

function ignoredLocals(ignore: string) {
  return {
    ...modules(20, "counted/m"),
    "counted/z-local.ts": "export const value = 1;\n",
    "hidden/a-local.ts": "export const value = 1;\n",
    ...modules(25, "hidden/m"),
    ...(ignore === "" ? {} : { ".gitignore": ignore }),
  };
}

test.each([
  ["a .gitignore", ignoredLocals("*-local.ts\n"), undefined],
  [
    "an anchored .gitignore",
    ignoredLocals("/counted/z-local.ts\n/hidden/a-local.ts\n"),
    undefined,
  ],
  ["Biome files.includes", ignoredLocals(""), ["**/*-local.ts"]],
])(
  "max-files-per-directory counts only files %s leaves to Check",
  (_name, files, ignorePatterns) => {
    const diagnostics = run(
      "max-files-per-directory",
      files,
      undefined,
      ignorePatterns,
    );

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.message).toContain("holds 25 source files");
    expect(basename(diagnostics[0]?.filename ?? "")).toBe("m-0.ts");
    expect(basename(dirname(diagnostics[0]?.filename ?? ""))).toBe("hidden");
  },
);

test("max-files-per-directory counts files a negated ignore pattern keeps", () => {
  const diagnostics = run("max-files-per-directory", {
    ...modules(20),
    "keep-local.ts": "export const value = 1;\n",
    "skip-local.ts": "export const value = 1;\n",
    ".gitignore": "*-local.ts\n!keep-local.ts\n",
  });

  expect(diagnostics).toHaveLength(1);
  expect(diagnostics[0]?.message).toContain("holds 21 source files");
  expect(basename(diagnostics[0]?.filename ?? "")).toBe("keep-local.ts");
});

test("max-files-per-directory honours an allowlist entry exactly and asks to lower it", () => {
  const diagnostics = run(
    "max-files-per-directory",
    {
      ...modules(25, "unlisted/module"),
      ...modules(25, "exact/module"),
      ...modules(25, "grown/module"),
      ...modules(25, "stale/module"),
    },
    { allow: { exact: 25, grown: 24, stale: 30 } },
  );

  const message = (directory: string) =>
    diagnostics.find(
      ({ filename }) => basename(dirname(filename)) === directory,
    )?.message;

  expect(diagnostics).toHaveLength(3);
  expect(message("unlisted")).toContain("holds 25 source files");
  expect(message("exact")).toBeUndefined();
  expect(message("grown")).toContain("grew to 25");
  expect(message("stale")).toContain("lower its maxFilesPerDirectory entry");
});


test("counts the whole folder of a selected source, less ignored files", () => {
  const files = {
    "src/a.ts": "export {};",
    "src/b.ts": "export {};",
    "src/c.ts": "export {};",
  };
  expect(checkRule("maxFilesPerDirectory", files, { max: 1 }, ["src/b.ts", "src/c.ts"])).toEqual([
    expect.objectContaining({ file: "src/a.ts", message: expect.stringContaining("holds 3") }),
  ]);
  expect(checkRule("maxFilesPerDirectory", files, {
    max: 1, ignore: ["src/a.ts"],
  }, ["src/c.ts"])).toEqual([
    expect.objectContaining({ file: "src/b.ts", message: expect.stringContaining("holds 2") }),
  ]);
  expect(checkRule("maxFilesPerDirectory", files, { max: 2, ignore: ["src/a.ts"] }, ["src/c.ts"])).toEqual([]);
});
