# One check command runs Biome and our own runner

Biome plugins cannot read the filesystem, but 13 of upstream's 34 rules depend on other files or on the repository's layout. `landmines check` therefore runs the other 21 through Biome and those 13 through our own Node runner, using rule code copied from upstream (MIT), and returns one report and one exit code. The main users are coding agents, which act on command output rather than editor diagnostics, so accuracy on every run matters more than showing all findings inside Biome.

## Considered Options

- **Snapshot**: a scanner records what the 13 rules need and Biome plugins import the record. Every finding would appear in Biome, but an agent could trust results from a stale snapshot.
- **Run the 13 rules through oxlint**: almost no code, but users must never have to install oxlint. This also rules out depending on `@interfere/landmines`, because npm installs its oxlint peer dependency automatically.
- **Biome only**: no extra command, but most of the 13 rules are impossible or lose their cross-file checks.

## Consequences

- Plain `biome check` and editors show only the 21 native rules.
- `biome-ignore` comments do not silence the 13 project rules; their exceptions live in the settings file.
- `testFileNames` stays a Native Rule although Check passes it the package folders it found, because its verdict needs each file's path within its package. In a user's own Biome config the rule has only the file and the settings, so it takes the installation root as the package.
- Upstream fixes to the 13 rules can be copied over almost unchanged.
