# biome-plugin-landmines

## 0.2.1

### Patch Changes

- Name the package in the README's `npm exec` commands and refuse downloads, so
  they cannot run the unrelated `landmines` npm package when this plugin is not
  installed. If you copied the old command into `AGENTS.md`, replace it with
  `npm exec --no --package=biome-plugin-landmines -- landmines check --json`.

## 0.2.0

### Minor Changes

- Enable the nine remaining Baseline Project Rules, bringing Check to all 34
  rules. Document installation and migration for coding agents, and verify
  compatibility and clean tarball installs in CI.
- Accept every Biome config that Biome does: configs with `overrides`,
  `.biome.json` and `.biome.jsonc`, and configs that turn the linter off.
- Read `landmines.config.js` with either `export default` or
  `module.exports`, whatever the package's `type`.
- Report files over Biome's `files.maxSize` as `unchecked` errors.
- Match upstream's verdicts for bare `expect()` calls, documentation in
  ambient modules and namespaces, and return types that name their function.
- Run Project Rules on the scripts in Vue, Svelte and Astro files, and let
  `ignore` patterns match names that start with a dot.
- Use Landmines rule names in every message, keep settings file output out of
  `--json`, and remove temporary files when a signal stops Check.

## 0.1.0

### Minor Changes

- Introduce `landmines check` for Biome projects. Run 21 Native Rules and four
  Project Rules, including the complete recommended preset, with text and JSON
  output. The package requires Node 22.18 and Biome 2.6.12 or later.
