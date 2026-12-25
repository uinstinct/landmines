import { ResolverFactory, type NapiResolveOptions } from "oxc-resolver";

const resolverOptions = {
  tsconfig: "auto",
  symlinks: false,
  extensions: [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"],
  extensionAlias: {
    ".js": [".ts", ".tsx", ".js"],
    ".mjs": [".mts", ".mjs"],
    ".cjs": [".cts", ".cjs"],
  },
} satisfies NapiResolveOptions;

const resolver = new ResolverFactory({
  ...resolverOptions,
  conditionNames: ["monorepo", "import", "node", "default"],
});

export function resolveImport(importer: string, specifier: string) {
  return resolver.resolveFileSync(importer, specifier).path;
}

export function resolveSource(importer: string, specifier: string) {
  const target = resolveImport(importer, specifier);

  return target !== undefined &&
    /\.[cm]?[jt]sx?$/u.test(target) &&
    !/\.d\.[cm]?ts$/u.test(target)
    ? target
    : undefined;
}
