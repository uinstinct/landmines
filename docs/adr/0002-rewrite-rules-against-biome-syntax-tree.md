# Rewrite rules against Biome's syntax tree

Native rules are rewritten against Biome's syntax tree and semantic model instead of reusing upstream's ESTree code, so upstream fixes to them must be ported by hand. Reuse was too slow on Biome 2.6.12: parsing one 2,552-line file with a bundled `@babel/parser` took about 1.1 s, and separate plugin files did not share state, so each rule would repeat the work.

## Considered Options

- **Bundle a parser and run upstream's rules unchanged**: rejected for the parse cost above.
- **Convert Biome's tree to ESTree**: visiting every node of that file took about 40 ms before any conversion, again per rule.
