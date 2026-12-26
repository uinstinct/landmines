# biome-plugin-landmines

Run Landmines in a Biome project to catch unreliable tests, hidden failures,
and repository clutter. The port targets
[@interfere/landmines 0.5.0](https://www.npmjs.com/package/@interfere/landmines/v/0.5.0).
Upstream is copyright Interfere, Inc. See [LICENSE](LICENSE).

## Install and run

From the repository root, use Node 22.18 or later and Biome 2.6.12 or later.
Keep your existing Biome installation if it meets that requirement.

```sh
npm install -D biome-plugin-landmines
npm exec --no --package=biome-plugin-landmines -- landmines check --json
```

Keep `--no` and `--package`. An unrelated npm package is named `landmines`, and
without these flags npm can run it when this plugin is not installed.

If the project needs Biome, also install it with
`npm install -D @biomejs/biome@^2.6.12`.

Add Landmines to the existing lint command. A project that already runs
`biome check` can use the following script.

```json
{
  "scripts": {
    "lint": "biome check && landmines check"
  }
}
```

Add the following instructions to your project's `AGENTS.md`.

> Run `npm exec --no --package=biome-plugin-landmines -- landmines check --json`
> from the repository root before finishing a change. Use each finding's file,
> rule and message to fix its cause. If Check exits 2, resolve the setup error
> printed to stderr and rerun. Run `npm run lint` for the project's full lint
> checks.

In CI, run the same lint script after installing dependencies from your
lockfile.

```yaml
- run: npm ci
- run: npm run lint
```

## Check command

```text
landmines check [paths...] [--json] [--fix]
```

- With no paths, Check covers the repository using Biome's file selection,
  including nested configurations and Git ignore rules when enabled. Run
  `landmines check packages/app --json` to narrow the selection. A Project
  Rule can report on a related file outside the selected paths. Rules about
  a whole folder count every covered file in it, so a selected file gives
  the same verdict as a full Check.
- Check keeps your Biome file selection, version control, parser and override
  settings. It ignores `linter.enabled`, including in overrides, nested
  configs and language sections such as `javascript.linter`. To leave files
  out, use `files.includes` or `linter.includes`.
- Text is the default. With `--json`, stdout contains one object with
  `summary.errors`, `summary.warnings` and `findings`. Each finding has a
  `rule`, `severity`, `message` and repository-relative `file`, plus
  `line` and `column` when available. Besides rule names, `rule` can be
  `parse` for a syntax error or `unchecked` for a file over Biome's
  `files.maxSize`. Both are errors. Anything the settings file prints goes to
  stderr.
- `--fix` applies the safe whitespace edits from
  `paddingBetweenStatements` and reports the remaining findings.

| Exit | Meaning |
| --- | --- |
| 0 | Check completed without errors. Warnings pass. |
| 1 | Check reported an error-level finding, a parse error or an unchecked file. |
| 2 | Check failed to run. Read stderr for the cause. |

## Settings

Put `landmines.config.js` at the repository root. Export a plain JavaScript
object that Biome can load, using literals and no Node APIs or imports.
`export default` and `module.exports` both work, whatever `type` your
`package.json` has.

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

The default `recommended` preset enables correctness and suspicious rules.
The other presets are `correctness`, `suspicious`, `pedantic`, `style`,
`restriction` and `all`. Use `presets: []` to start with no rules.
Individual overrides accept `"off"`, `"warn"`, `"error"` or
`[severity, options]`. Each Project Rule accepts `ignore` globs against
repository-relative paths. Use the Landmines names below in settings.
An `ignore` pattern also matches files and folders that start with a dot.
Invalid settings cause exit 2.

In a package with `"type": "commonjs"`, which `npm init -y` can write, your
own `biome check` parses `.js` files as scripts and reports `export default`
in `landmines.config.js` as a syntax error. Write `module.exports = { ... }`
there, or exclude the file in your Biome config. `landmines check` accepts
either.

## Native Rules in Biome and editors

Plain `biome check` and Biome editors run only the Native Rules explicitly
registered in your Biome configuration. Run `landmines check` for the Project
Rules and automatic preset expansion.

For a Biome config at the repository root, register the desired plugin files.

```json
{
  "plugins": [
    "./node_modules/biome-plugin-landmines/dist/native/noSilentCatch.js",
    "./node_modules/biome-plugin-landmines/dist/native/suspicious/noTestDoubles.js",
    "./node_modules/biome-plugin-landmines/dist/native/style-restriction/maxFileLines.js"
  ]
}
```

Use `dist/native/` for correctness, `dist/native/suspicious/` for
suspicious, and `dist/native/style-restriction/` for the other Native Rules.
The filename is the Landmines name followed by `.js`. Direct registration
enables the listed rules and reads explicit overrides from the
`landmines.config.js` above the installation's outermost `node_modules`.

Use a named suppression for a Native Rule and include a reason.

```ts
// biome-ignore lint/plugin/noSilentCatch: The runtime logs this rejection.
void job.catch(() => {});
```

For Project Rule exceptions, use settings such as `ignore`.

## Rule names and release milestones

Release **0.1.0** contains 21 Native Rules and four Project Rules, including
all of `recommended`. Release **0.2.0** adds nine Project Rules for a total
of 34.

<!-- BEGIN GENERATED RULE TABLE -->
| Upstream | Landmines | Category | Default severity | Engine | Since |
| --- | --- | --- | --- | --- | --- |
| `no-conditional-expect` | `noConditionalExpect` | correctness | error | native | 0.1.0 |
| `no-project-max-workers` | `noProjectMaxWorkers` | correctness | error | native | 0.1.0 |
| `no-self-container-query` | `noSelfContainerQuery` | correctness | error | native | 0.1.0 |
| `no-silent-catch` | `noSilentCatch` | correctness | error | native | 0.1.0 |
| `no-stale-render-assertion` | `noStaleRenderAssertion` | correctness | error | native | 0.1.0 |
| `strict-msw` | `strictMsw` | correctness | error | native | 0.1.0 |
| `declared-test-inputs` | `declaredTestInputs` | pedantic | warn | project | 0.2.0 |
| `max-exports-per-module` | `maxExportsPerModule` | pedantic | warn | project | 0.1.0 |
| `max-file-lines` | `maxFileLines` | pedantic | warn | native | 0.1.0 |
| `max-files-per-directory` | `maxFilesPerDirectory` | pedantic | warn | project | 0.2.0 |
| `no-prefix-cluster` | `noPrefixCluster` | pedantic | warn | project | 0.2.0 |
| `colocated-tests` | `colocatedTests` | restriction | error | project | 0.2.0 |
| `no-comments` | `noComments` | restriction | error | native | 0.1.0 |
| `no-github-scripts` | `noGithubScripts` | restriction | error | project | 0.2.0 |
| `no-scripts-directory` | `noScriptsDirectory` | restriction | error | project | 0.2.0 |
| `package-exports` | `packageExports` | restriction | error | project | 0.2.0 |
| `package-scripts` | `packageScripts` | restriction | warn | project | 0.2.0 |
| `test-dir-only-cross-functional` | `testDirOnlyCrossFunctional` | restriction | error | project | 0.2.0 |
| `test-file-names` | `testFileNames` | restriction | error | native | 0.1.0 |
| `no-explicit-return-types` | `noExplicitReturnTypes` | style | warn | native | 0.1.0 |
| `no-inline-hex-encoding` | `noInlineHexEncoding` | style | warn | native | 0.1.0 |
| `padding-between-statements` | `paddingBetweenStatements` | style | warn | native | 0.1.0 |
| `no-clipboard-read-text` | `noClipboardReadText` | suspicious | error | native | 0.1.0 |
| `no-cold-import-in-test` | `noColdImportInTest` | suspicious | error | project | 0.1.0 |
| `no-cold-start-in-test` | `noColdStartInTest` | suspicious | error | project | 0.1.0 |
| `no-elapsed-time-bound` | `noElapsedTimeBound` | suspicious | error | native | 0.1.0 |
| `no-fixed-sleep` | `noFixedSleep` | suspicious | error | project | 0.1.0 |
| `no-flake-masking` | `noFlakeMasking` | suspicious | error | native | 0.1.0 |
| `no-imported-mutation` | `noImportedMutation` | suspicious | error | native | 0.1.0 |
| `no-parameter-branch` | `noParameterBranch` | suspicious | error | native | 0.1.0 |
| `no-shared-signal` | `noSharedSignal` | suspicious | error | native | 0.1.0 |
| `no-styling-class-assertion` | `noStylingClassAssertion` | suspicious | error | native | 0.1.0 |
| `no-test-doubles` | `noTestDoubles` | suspicious | error | native | 0.1.0 |
| `no-unsignaled-poll` | `noUnsignaledPoll` | suspicious | error | native | 0.1.0 |
<!-- END GENERATED RULE TABLE -->

## Overlap with Biome

Check reports Landmines findings and parse errors. Your regular Biome
command still handles its built-in lint rules and formatting.

| Landmines rule | Related Biome rule | Shared coverage |
| --- | --- | --- |
| `noConditionalExpect` | [`noConditionalExpect`](https://biomejs.dev/linter/rules/no-conditional-expect/) | Conditional assertions in tests. Landmines also checks assertions inside test fakes. |
| `noSilentCatch` | [`noEmptyBlockStatements`](https://biomejs.dev/linter/rules/no-empty-block-statements/javascript/) | Empty rejection callback blocks. Landmines also checks expressions such as `() => undefined` when the promise is discarded. |
| `noImportedMutation` | [`useValidNamespaceImports`](https://biomejs.dev/linter/rules/use-valid-namespace-imports/javascript/) | Writes to namespace import members. Landmines also checks mutations through named and default imports. |
| `maxFileLines` | [`noExcessiveLinesPerFile`](https://biomejs.dev/linter/rules/no-excessive-lines-per-file/javascript/) | File length limits. Landmines excludes tests and generated files and supports per-file allowances. |

When both report the same issue in your pipeline, choose which rule's
coverage and options you want and disable the other in its settings.

## Differences from Baseline 0.5.0

- Rule names are camelCase, in settings and in every message. For example, a
  stale allowance says to lower the `maxFilesPerDirectory` entry where
  upstream says `max-files-per-directory`.
- Biome supplies syntax diagnostics and Native Rule locations. Use JSX-capable
  extensions for JSX and valid CommonJS syntax in `.cjs` files. The parity
  suite uses `module.exports` for the Baseline's CommonJS Vitest config case.
- Project Rules use Biome's selected source files in place of upstream's
  Oxlint ignore settings. Findings for related files such as manifests or
  workflow scripts point to those files directly. Use settings for Project
  Rule exceptions.
- `testDirOnlyCrossFunctional` and `colocatedTests` also check `.ts` files that
  use generic arrow functions such as `<T>(value: T) => value`. Upstream's
  parser reads `<T>` as JSX, fails, and skips the file without a report.
- Native Rules check the script that Biome checks in a Vue, Svelte or Astro
  file. Unless `html.experimentalFullSupportEnabled` is on, that is the first
  script block or the Astro frontmatter. Project Rules check every script
  block. Rules that select files by name, such as `maxExportsPerModule`,
  leave these files out, as upstream does.
- `noComments` accepts Biome suppression directives alongside the Baseline
  directives.
- `testFileNames` uses the nearest package manifest during Check. Direct Biome
  use estimates the owning package from the plugin installation root, which
  can affect results for nested packages.
- `paddingBetweenStatements` fixes run through `landmines check --fix`.
  The fix uses Biome's syntax and suppression decisions to apply whitespace edits.

## Development

Run `bun install`, `bun run typecheck` and `bun run test`. After changing
the registry, run `bun run build` and `node docs/generate-rule-table.mjs`.
After building, run `node tests/pack-install.mjs` to install the tarball in
a clean project and exercise Check through the installed command.
CI uses the minimum Biome on changes and the latest Biome on its weekly run.
