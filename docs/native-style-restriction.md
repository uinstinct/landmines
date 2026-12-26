# Native pedantic, style, and restriction rules

To use these rules directly in Biome, add their files from
`./node_modules/biome-plugin-landmines/dist/native/style-restriction/`
to the `plugins` array in your Biome config. The filenames are
`maxFileLines.js`, `noExplicitReturnTypes.js`, `noInlineHexEncoding.js`,
`paddingBetweenStatements.js`, `noComments.js`, and `testFileNames.js`.
Direct registration enables each listed rule. Explicit rule overrides in
the installed project's `landmines.config.js` supply its severity and options.

Suppress a finding with a named Biome directive on the preceding line.

```ts
// biome-ignore lint/plugin/noExplicitReturnTypes: This annotation pins an external contract.
export function count(): number { return 1; }
```

`landmines check --fix` uses Biome's syntax and suppression decisions to
replace whitespace between statements. Run the command to apply these edits
while preserving comments and indentation.

Direct Biome usage estimates the owning package from the installation root
for `testFileNames`. Check uses the nearest package manifest. `noComments`
accepts Biome suppression directives alongside the Baseline directives.
