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

## Correctness rules in Biome

Check includes all six correctness rules in the `correctness` and
`recommended` presets. To run one of these Native Rules in Biome directly or
in your editor, list its file under `plugins` in your Biome config. For example,
a root config can use:

```json
{
  "plugins": ["./node_modules/biome-plugin-landmines/dist/native/noSilentCatch.js"]
}
```

Use the camelCase name for the other plugin filenames and for suppressions,
such as `// biome-ignore lint/plugin/noSilentCatch: the runtime owns the promise`.
Plain Biome runs the configured Native Rules only. With a local installation,
these plugins look for rule overrides in the `landmines.config.js` above
the outermost `node_modules` in their installed path. Check uses the root and
validated settings it has already resolved.

### Differences from Baseline 0.5.0

| Upstream rule | Biome rule |
| --- | --- |
| `no-conditional-expect` | `noConditionalExpect` |
| `no-project-max-workers` | `noProjectMaxWorkers` |
| `no-self-container-query` | `noSelfContainerQuery` |
| `no-silent-catch` | `noSilentCatch` |
| `no-stale-render-assertion` | `noStaleRenderAssertion` |
| `strict-msw` | `strictMsw` |

Stale allowances point to `landmines.config.js` and use the camelCase rule
name. Biome supplies diagnostic locations and syntax errors. In particular,
use a JSX-capable extension for JSX fixtures. Check matches Baseline verdicts
and counts across the ported correctness cases.

## Suspicious rules in Biome

Check includes all nine Native Suspicious Rules in the `suspicious` and
`recommended` presets. To run one directly in Biome or in your editor, list
its plugin file under `plugins`, for example
`./node_modules/biome-plugin-landmines/dist/native/suspicious/noTestDoubles.js`.
Use the Biome name in settings and in suppressions such as
`biome-ignore lint/plugin/noTestDoubles`.

| Upstream rule | Biome rule |
| --- | --- |
| `no-clipboard-read-text` | `noClipboardReadText` |
| `no-elapsed-time-bound` | `noElapsedTimeBound` |
| `no-flake-masking` | `noFlakeMasking` |
| `no-imported-mutation` | `noImportedMutation` |
| `no-parameter-branch` | `noParameterBranch` |
| `no-shared-signal` | `noSharedSignal` |
| `no-styling-class-assertion` | `noStylingClassAssertion` |
| `no-test-doubles` | `noTestDoubles` |
| `no-unsignaled-poll` | `noUnsignaledPoll` |

Check exercises 1,160 Baseline cases for these rules through the built CLI.
Biome supplies diagnostic ranges and syntax errors. The parity suite uses
`module.exports` for the upstream `vitest.config.cjs` case that used
`export default`, so Check can exercise the rule on valid CommonJS.
Stale allowance messages name the camelCase rule and point to
`landmines.config.js`. Configure `noTestDoubles`'s `appFactories` and per-file
`allow` counts in the rule options.
