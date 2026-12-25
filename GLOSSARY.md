# Landmines for Biome

Biome lint rules that keep AI-written code honest: a port of the Oxlint rule set `@interfere/landmines`.

## Language

**Upstream**:
The original Oxlint rule set, `@interfere/landmines`, that this project ports.
_Avoid_: Original, source project

**Baseline**:
The one **Upstream** version whose behaviour this project promises to match.
_Avoid_: Target version, parity version

**Native Rule**:
A rule that Biome itself runs, reaching its verdict from the linted file and the settings alone.
_Avoid_: Simple rule, single-file rule

**Project Rule**:
A rule that concerns other files or the shape of the repository, so Biome cannot run it and the **Runner** does.
_Avoid_: Cross-file rule, repo rule, snapshot rule

**Runner**:
The part of this project that runs **Project Rules** against the files as they are on disk.
_Avoid_: Scanner, companion, host

**Check**:
One run of every enabled **Native Rule** and **Project Rule**, giving one report and one pass or fail.
_Avoid_: Lint, scan
