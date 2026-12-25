# biome-plugin-landmines

Landmines lint rules for Biome projects. This port uses
[@interfere/landmines 0.5.0](https://www.npmjs.com/package/@interfere/landmines/v/0.5.0)
as its baseline. Upstream is copyright Interfere, Inc. See [LICENSE](LICENSE).

## Settings

Put `landmines.config.js` at the repository root. Export a plain JavaScript
object without Node APIs or package imports.

```js
export default {
  presets: ["recommended", "pedantic"],
  rules: {
    noSilentCatch: "off",
    maxFileLines: ["warn", { max: 300 }],
    noFixedSleep: ["error", { ignore: ["tests/legacy/**"] }],
  },
};
```

The default preset is `recommended`. Select `correctness`, `suspicious`,
`pedantic`, `style`, `restriction`, or `all` in `presets` to change the
selection. Use an empty array to enable only the rules listed in `rules`.
Individual rules override presets and take `"off"`, `"warn"`, `"error"`, or
`[severity, options]`. Project Rules also accept `ignore` in their options.

## Project Rules

`landmines check` runs Project Rules on the JavaScript and TypeScript files
selected by Biome, including when you pass specific paths. Project Rules
can follow imports to read supporting files. The `ignore` option matches
project-relative file paths. Use it for Project Rule exceptions.

Plain `biome check` and Biome's editor integration run Native Rules only.
The Baseline's fixed-sleep allowance message points to `landmines.config.js`
in this port.

## Development

Use Node 22.18 or later, Biome 2.6.12 or later, and Bun. Install dependencies
with `bun install`. Run `bun run test` to build the package and exercise
settings through the CLI, and `bun run typecheck` to check types.
