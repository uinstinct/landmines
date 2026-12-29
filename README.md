<p align="center">
  <img src="docs/assets/banner.svg" alt="Landmines. Your coding agent says it’s done. Landmines checks what it hid." width="100%">
</p>

<div align="center">

[![npm version](https://img.shields.io/npm/v/biome-plugin-landmines?color=ffb454&labelColor=222831)](https://www.npmjs.com/package/biome-plugin-landmines) [![CI](https://github.com/uinstinct/landmines/actions/workflows/compatibility.yml/badge.svg?branch=main)](https://github.com/uinstinct/landmines/actions/workflows/compatibility.yml) [![MIT license](https://img.shields.io/npm/l/biome-plugin-landmines?color=7ee787&labelColor=222831)](https://github.com/uinstinct/landmines/blob/main/LICENSE)

[![Biome 2.6.12 or later](https://img.shields.io/badge/biome-%E2%89%A5%202.6.12-60a5fa?labelColor=222831&logo=biome&logoColor=white)](https://biomejs.dev) [![Node 22.18 or later](https://img.shields.io/badge/node-%E2%89%A5%2022.18-5fa04e?labelColor=222831&logo=nodedotjs&logoColor=white)](https://nodejs.org) [![npm](https://img.shields.io/badge/npm-CB3837?logo=npm&logoColor=white)](#set-it-up-by-hand) [![pnpm](https://img.shields.io/badge/pnpm-F69220?logo=pnpm&logoColor=white)](#set-it-up-by-hand) [![yarn](https://img.shields.io/badge/yarn-2C8EBB?logo=yarn&logoColor=white)](#set-it-up-by-hand)

[How it works](#how-it-works) · [Set up with your agent](#set-it-up-with-your-agent) · [Set up by hand](#set-it-up-by-hand) · [Rules](#rules) · [Settings](#settings) · [Editors](#native-rules-in-biome-and-editors) · [Changelog](CHANGELOG.md)

</div>

**Landmines keeps AI-written code honest.** Coding agents want green checks, and
sometimes they get them by hiding a problem instead of fixing it. Landmines
finds those spots and tells the agent how to fix them properly.

<p align="center">
  <a href="https://uinstinct.github.io/landmines/#video"><img src="docs/video/landmines.gif" alt="A field of green checks under the line “Your agent says it’s done.” A click sets off a mine. Landmines flags five problems in a test, the agent fixes them, and the count drops from 5 errors to 0." width="800"></a>
  <br>
  <sub><a href="https://uinstinct.github.io/landmines/#video">Watch with sound</a> · 30 seconds · Music: “Cipher” by <a href="https://incompetech.com">Kevin MacLeod</a>, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a></sub>
</p>

| When your agent… | Landmines tells it to… | Rule |
| --- | --- | --- |
| retries a flaky test until it passes | fix what makes it flaky | `noFlakeMasking` |
| sleeps for 500 ms and hopes that's enough | wait for the real event | `noFixedSleep` |
| mocks the code the test depends on | use the real code | `noTestDoubles` |
| puts an assertion where it may never run | make sure it always runs | `noConditionalExpect` |
| swallows an error with `.catch(() => {})` | handle or record it | `noSilentCatch` |

These are 5 of its 34 lint rules, which run on top of [Biome](https://biomejs.dev).

## How it works

1. **You set it up once** by pasting [a prompt](#set-it-up-with-your-agent) into your agent.
2. **Your agent runs `landmines check`** before it finishes a change.
3. **It fixes what Landmines finds.** Each finding gives the file, the line and
   what to do instead.

Setup also adds the check to your lint script. If CI runs that script, it catches
anything your agent skipped.

## Set it up with your agent

Open your repository in Claude Code, Codex or another coding agent and paste
this:

```text
Set up biome-plugin-landmines in this repository. It adds lint rules to Biome
that catch flaky tests and swallowed errors.
Docs: https://github.com/uinstinct/landmines#readme

1. Check that Node is 22.18 or later. Find the package manager from the
   lockfile. If it is Yarn 2 or later using Plug'n'Play, stop and tell me:
   Landmines needs `nodeLinker: node-modules`.
2. From the repository root, install biome-plugin-landmines as a dev
   dependency. Also install @biomejs/biome@^2.6.12 if Biome is missing or older
   than 2.6.12.
3. Run the check command for the package manager. Don't use npx or dlx, because
   an unrelated npm package is named "landmines".
   - npm: npm exec --no --package=biome-plugin-landmines -- landmines check --json
   - pnpm: pnpm exec landmines check --json
   - yarn: yarn run landmines check --json
   Exit 0 means no errors, 1 means it found problems, and 2 means it failed to
   run. On 2, fix the setup error printed to stderr and run it again.
4. Append "&& landmines check" to the lint script in package.json. If there is
   no lint script, create "biome check && landmines check".
5. Add this to AGENTS.md, or to CLAUDE.md if that is the file this repository
   uses, with the check command from step 3 filled in:
   "Run `<check command>` from the repository root before finishing a change.
   Use each finding's file, rule and message to fix its cause. If it exits 2,
   resolve the setup error printed to stderr and rerun."
6. Don't fix existing findings, turn rules off or add suppressions yet. Show me
   the number of findings per rule, then ask what I want to do about them.
```

## See it catch something

An agent could easily write this test, and it passes Biome's default lint rules:

```ts
vi.mock("./payments");

test("charges the card", { retry: 3 }, async () => {
  const order = checkout({ total: 42 });
  await new Promise((resolve) => setTimeout(resolve, 500));

  if (order.paid) {
    expect(order.total).toBe(42);
  }
});
```

If the charge never goes through, the test still passes. Landmines finds four
problems in it, and a fifth in the code it tests:

<p align="center">
  <img src="docs/assets/check.svg" alt="Biome lint reports nothing. Landmines check then reports noTestDoubles, noFlakeMasking, noFixedSleep and noConditionalExpect in the test, and noSilentCatch in the source file, each with advice on the fix." width="860">
</p>

## Set it up by hand

You need Node 22.18 or later and Biome 2.6.12 or later. From the repository
root, install Landmines and run it with your package manager.

![npm](https://img.shields.io/badge/npm-CB3837?logo=npm&logoColor=white)

```sh
npm install -D biome-plugin-landmines
npm exec --no --package=biome-plugin-landmines -- landmines check
```

![pnpm](https://img.shields.io/badge/pnpm-F69220?logo=pnpm&logoColor=white)

```sh
pnpm add -D biome-plugin-landmines
pnpm exec landmines check
```

![yarn](https://img.shields.io/badge/yarn-2C8EBB?logo=yarn&logoColor=white)

```sh
yarn add -D biome-plugin-landmines
yarn run landmines check
```

If the project doesn't have Biome yet, install `@biomejs/biome@^2.6.12` the
same way.

> [!IMPORTANT]
> With npm, keep `--no` and `--package`. An unrelated npm package is named
> `landmines`, and without these flags npm can run it when this plugin is not
> installed. For the same reason, avoid `pnpm dlx` and `yarn dlx`.

> [!NOTE]
> Yarn 2 and later need `nodeLinker: node-modules` in `.yarnrc.yml`. Biome
> can't load the rules from a Plug'n'Play install.

Then add Landmines to your lint script, and run that script in CI.

```json
{
  "scripts": {
    "lint": "biome check && landmines check"
  }
}
```

To have your agent run it too, add this to `AGENTS.md` or `CLAUDE.md`. With pnpm
or yarn, swap in the command from above and add `--json`.

```md
Run `npm exec --no --package=biome-plugin-landmines -- landmines check --json`
from the repository root before finishing a change. Use each finding's file,
rule and message to fix its cause. If it exits 2, resolve the setup error
printed to stderr and rerun.
```

## Rules

The `recommended` preset is on by default and covers the correctness and
suspicious rules. The rest are opt-in through [settings](#settings).

Biome itself runs the `native` rules. The `project` rules look at other files
or the shape of the repository, so only `landmines check` runs them.

<!-- BEGIN GENERATED RULE TABLE -->

### Correctness (recommended)

| Rule | What it asks for | Severity | Engine |
| --- | --- | --- | --- |
| `noConditionalExpect` | Disallow conditional assertions, including inside test fakes. | error | native |
| `noProjectMaxWorkers` | Reject ignored maxWorkers settings inside named Vitest projects. | error | native |
| `noSelfContainerQuery` | Disallow container query variants on the element that declares the container. | error | native |
| `noSilentCatch` | Disallow an empty rejection handler on a discarded promise; handle or record the rejection. | error | native |
| `noStaleRenderAssertion` | Require a rendered hook value to be polled, not read synchronously after a poll on other state. | error | native |
| `strictMsw` | Fail tests on requests that no MSW handler covers instead of letting them reach the network. | error | native |

### Suspicious (recommended)

| Rule | What it asks for | Severity | Engine |
| --- | --- | --- | --- |
| `noClipboardReadText` | Disallow navigator.clipboard.readText() in browser-mode test files, which share one Chromium clipboard across parallel iframes. | error | native |
| `noColdImportInTest` | Keep the first, cold dynamic import of a module outside test assertion budgets. | error | project |
| `noColdStartInTest` | Keep process and runtime cold starts outside test assertion budgets. | error | project |
| `noElapsedTimeBound` | Assert deadline ordering instead of elapsed wall-clock upper bounds. | error | native |
| `noFixedSleep` | Disallow awaiting a fixed real-time sleep in a test or hook body, and Playwright's timed waits anywhere. | error | project |
| `noFlakeMasking` | Fix flaky tests at their cause instead of retrying them or raising their timeouts. | error | native |
| `noImportedMutation` | Inject test values through options or bindings instead of assigning to, defining or deleting properties of an imported module's object. | error | native |
| `noParameterBranch` | Keep parameterised test expectations in the case table. | error | native |
| `noSharedSignal` | Disallow storing an AbortSignal.timeout at module or describe scope of a test file, and sharing one AbortController across its tests. | error | native |
| `noStylingClassAssertion` | Assert accessible state in browser tests, not the colour-role or visibility classes that style it. | error | native |
| `noTestDoubles` | Keep real implementations in tests; intercept network requests with MSW and allow observation-only spies. | error | native |
| `noUnsignaledPoll` | Disallow expect.poll, vi.waitFor, vi.waitUntil and Testing Library's waitFor on request recorders and spy state, which race a deadline instead of awaiting a signal. | error | native |

### Pedantic

| Rule | What it asks for | Severity | Engine |
| --- | --- | --- | --- |
| `declaredTestInputs` | Keep package tests to their own package's files: a read outside the package is invisible to Vitest --changed and widens the package's Turbo inputs. Allowlisted files must still declare each read as a Turbo test input. | warn | project |
| `maxExportsPerModule` | Limit the number of names a module exports (tests and generated files excluded). A Cloudflare Worker's wrangler main does not count the classes and entrypoints its wrangler config binds. | warn | project |
| `maxFileLines` | Limit the length of a source file (tests and generated files excluded). | warn | native |
| `maxFilesPerDirectory` | Limit the source files that sit directly in one directory (tests and generated files excluded). | warn | project |
| `noPrefixCluster` | Group 3 or more sibling modules that share a &lt;prefix>- stem into a folder. | warn | project |

### Style

| Rule | What it asks for | Severity | Engine |
| --- | --- | --- | --- |
| `noExplicitReturnTypes` | Infer return types on function implementations. | warn | native |
| `noInlineHexEncoding` | Disallow per-byte toString(16).padStart(2, '0') hex encoding; use Uint8Array.prototype.toHex() or one shared helper. | warn | native |
| `paddingBetweenStatements` | Require blank lines between statements outside compact declaration, assertion, assignment, import and overload groups. | warn | native |

### Restriction

| Rule | What it asks for | Severity | Engine |
| --- | --- | --- | --- |
| `colocatedTests` | Keep unit tests beside their implementation; its local test/ directory holds only end-to-end, integration and Worker runtime suites. | error | project |
| `noComments` | Allow only functional directives, single-line comments with an allowed prefix such as WARNING:, and exported public API TSDoc. | error | native |
| `noGithubScripts` | Keep Python, TypeScript, and shell script files out of .github. | error | project |
| `noScriptsDirectory` | Keep code out of scripts folders: use the framework, vendor CLI or maintained GitHub Action that owns the job, or put the code in the package that owns it. | error | project |
| `packageExports` | Declare intentional package interfaces instead of unrestricted source exports. | error | project |
| `packageScripts` | Keep package.json scripts to standard task names that call a tool, not bespoke names or TypeScript files run with bun or node. | warn | project |
| `testDirOnlyCrossFunctional` | Keep test directories for cross-functional suites: end-to-end, integration, Worker runtime and black-box tests. | error | project |
| `testFileNames` | Name tests, fixtures and test helpers with the repository's suffixes. | error | native |

<!-- END GENERATED RULE TABLE -->

<details>
<summary><b>Overlap with Biome's own rules</b></summary>

<br>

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

</details>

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

## Coming from the Oxlint version

This is a port of
[@interfere/landmines 0.5.0](https://www.npmjs.com/package/@interfere/landmines/v/0.5.0),
the Baseline whose behaviour it matches. Each rule keeps its upstream name in
camelCase, so `no-silent-catch` becomes `noSilentCatch`.

<details>
<summary><b>Differences from Baseline 0.5.0</b></summary>

<br>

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

</details>

## Development

Run `bun install`, `bun run typecheck` and `bun run test`. After changing
the registry, run `bun run build` and `node docs/generate-rule-table.mjs`.
After building, run `node tests/pack-install.mjs` to install the tarball in
a clean project and exercise Check through the installed command.
CI uses the minimum Biome on changes and the latest Biome on its weekly run.

## License

[MIT](LICENSE). The upstream rules are copyright Interfere, Inc.
