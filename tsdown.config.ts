import { defineConfig, type UserConfig } from "tsdown";

/** Build each Native Rule in a folder as its own plugin file for Biome. */
function nativeRules(folder: string, outDir: string): UserConfig {
  return {
    entry: [`src/native/${folder}/*.ts`, `!src/native/${folder}/*-helpers.ts`],
    outDir,
    format: "esm",
    platform: "neutral",
    deps: { neverBundle: ["@biomejs/runtime/plugin"] },
    outExtensions: () => ({ js: ".js" }),
    dts: false,
  };
}

export default defineConfig([
  {
    entry: ["src/index.ts", "src/cli.ts"],
    format: "esm",
    platform: "node",
    target: "node22.18",
    dts: true,
  },
  nativeRules("correctness", "dist/native"),
  nativeRules("suspicious", "dist/native/suspicious"),
  nativeRules("style-restriction", "dist/native/style-restriction"),
]);
