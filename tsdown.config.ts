import { defineConfig } from "tsdown";

export default defineConfig([
  {
    entry: ["src/index.ts", "src/cli.ts"],
    format: "esm",
    platform: "node",
    target: "node22.18",
    dts: true,
  },
  {
    entry: ["src/native/correctness/*.ts", "!src/native/correctness/*-helpers.ts"],
    outDir: "dist/native",
    format: "esm",
    platform: "neutral",
    deps: { neverBundle: ["@biomejs/runtime/plugin"] },
    outExtensions: () => ({ js: ".js" }),
    dts: false,
  },
]);
