// Cases from @interfere/landmines 0.5.0. See LICENSE.
import { expect, test } from "vitest";
import { checkRule } from "./fixtures.js";

function run(
  files: Record<string, string>,
  options?: { allow?: Record<string, number>; max?: number },
) {
  return checkRule("maxExportsPerModule", files, options);
}

test("max-exports-per-module counts declarations, specifiers, defaults and star exports", () => {
  const diagnostics = run(
    {
      "barrel.ts": [
        "export const a = 1, b = 2;",
        "export function c() {}",
        "export type D = 1;",
        "const e = 1;",
        "export { e, e as f };",
        'export * from "./other.ts";',
        "export default 1;",
      ].join("\n"),
    },
    { max: 7 },
  );

  expect(diagnostics).toHaveLength(1);
  expect(diagnostics[0]?.message).toContain("exports 8 names");
});

test("max-exports-per-module accepts a module at the limit and ignores tests", () => {
  const exported = (count: number) =>
    Array.from({ length: count }, (_, index) => `export const x${index} = 1;`).join("\n");

  expect(run({ "ok.ts": exported(6) }, { max: 6 })).toStrictEqual([]);

  expect(run({ "many.test.ts": exported(20) }, { max: 6 })).toStrictEqual([]);
});

test("max-exports-per-module allowlist is a ceiling", () => {
  const source = Array.from({ length: 10 }, (_, index) => `export const x${index} = 1;`).join("\n");

  const messages = (allow: Record<string, number>) =>
    run({ "many.ts": source }, { max: 6, allow }).map(({ message }) => message);

  expect(messages({ "many.ts": 12 })).toStrictEqual([]);
  expect(messages({ "many.ts": 8 })[0]).toContain("now exports 10 names");
});

const boundClasses = Array.from({ length: 9 }, (_, index) => `Lantern${index}`);

const workerSource = (helpers: number) =>
  [
    ...boundClasses.map((name) => `export class ${name} extends Object {}`),
    ...Array.from({ length: helpers }, (_, index) => `export const helper${index} = ${index};`),
    "export default { fetch: () => new Response() };",
  ].join("\n");

const wrangler = (main: string, nested = false) => {
  const self = nested ? "beacon-staging" : "beacon";

  const bindings = {
    durable_objects: {
      bindings: boundClasses
        .slice(0, 3)
        .map((name) => ({ name: name.toUpperCase(), class_name: name })),
    },
    workflows: [{ name: "flow", binding: "FLOW", class_name: boundClasses[3] }],
    migrations: [
      {
        tag: "v1",
        new_classes: [boundClasses[4]],
        new_sqlite_classes: [boundClasses[5]],
        renamed_classes: [{ from: "OldLantern", to: boundClasses[6] }],
      },
    ],
    services: [
      { binding: "SELF", service: self, entrypoint: boundClasses[7] },
      { binding: "LOOP", service: self, entrypoint: boundClasses[8] },
    ],
  };

  return [
    "// Synthetic Worker configuration",
    JSON.stringify(
      nested
        ? { name: "beacon", main, env: { staging: bindings } }
        : { name: "beacon", main, ...bindings },
      undefined,
      2,
    ).replace(/\n\}$/u, ",\n}"),
    "",
  ].join("\n");
};

test("max-exports-per-module does not count the classes a Worker main's wrangler config binds", () => {
  expect(
    run({
      "package.json": '{"type":"module"}\n',
      "wrangler.jsonc": wrangler("./src/index.ts"),
      "src/index.ts": workerSource(0),
    }),
  ).toStrictEqual([]);

  expect(
    run({
      "package.json": '{"type":"module"}\n',
      "wrangler.jsonc": wrangler("./src/index.ts"),
      "src/index.ts": [
        ...boundClasses.map((name) => `export { ${name} } from "./${name}.ts";`),
        "export default {};",
      ].join("\n"),
    }),
  ).toStrictEqual([]);
});

test("max-exports-per-module still counts a Worker main's default and unbound exports", () => {
  const diagnostics = run(
    {
      "package.json": '{"type":"module"}\n',
      "wrangler.jsonc": wrangler("./src/index.ts"),
      "src/index.ts": workerSource(7),
    },
    { max: 6 },
  );

  expect(diagnostics).toHaveLength(1);
  expect(diagnostics[0]?.message).toContain("exports 8 names");
});

test("max-exports-per-module counts bound class names in a module that is not the Worker main", () => {
  const diagnostics = run({
    "package.json": '{"type":"module"}\n',
    "wrangler.jsonc": wrangler("./src/index.ts"),
    "src/index.ts": "export default {};\n",
    "src/classes.ts": workerSource(0),
  });

  expect(diagnostics).toHaveLength(1);
  expect(diagnostics[0]?.message).toContain("exports 10 names");
});

test("max-exports-per-module reads bindings from env blocks", () => {
  expect(
    run({
      "package.json": '{"type":"module"}\n',
      "wrangler.json": wrangler("src/index.ts", true).replace(
        "// Synthetic Worker configuration\n",
        "",
      ),
      "src/index.ts": workerSource(0),
    }),
  ).toStrictEqual([]);
});

test("max-exports-per-module ignores a wrangler config whose main is another file or beyond the package root", () => {
  expect(
    run({
      "package.json": '{"type":"module"}\n',
      "wrangler.jsonc": wrangler("./src/worker.ts"),
      "src/index.ts": workerSource(0),
    }),
  ).toHaveLength(1);

  expect(
    run({
      "wrangler.jsonc": wrangler("./app/src/index.ts"),
      "app/package.json": "{}\n",
      "app/src/index.ts": workerSource(0),
    }),
  ).toHaveLength(1);
});

test("max-exports-per-module reports a Worker main's allowlist entry as stale once bound classes stop counting", () => {
  const diagnostics = run(
    {
      "package.json": '{"type":"module"}\n',
      "wrangler.jsonc": wrangler("./src/index.ts"),
      "src/index.ts": workerSource(0),
    },
    { allow: { "src/index.ts": 10 } },
  );

  expect(diagnostics).toHaveLength(1);
  expect(diagnostics[0]?.message).toContain(
    "exports 1 names, within the 6 limit; remove its max-exports-per-module allowlist entry src/index.ts",
  );
});

const entrypointWorker = (config: object) => ({
  "package.json": '{"type":"module"}\n',
  "wrangler.json": JSON.stringify({
    name: "beacon",
    main: "src/index.ts",
    ...config,
  }),
  "src/index.ts": [
    "export class Foo extends Object {}",
    "export class Bar extends Object {}",
    "export default {};",
  ].join("\n"),
});

test("max-exports-per-module counts an entrypoint the Worker binds on another Worker", () => {
  const diagnostics = run(
    entrypointWorker({
      services: [
        { binding: "PEER", service: "lighthouse", entrypoint: "Foo" },
        { binding: "SELF", service: "beacon", entrypoint: "Bar" },
      ],
    }),
    { max: 1 },
  );

  expect(diagnostics).toHaveLength(1);
  expect(diagnostics[0]?.message).toContain("exports 2 names");
});

test("max-exports-per-module exempts an entrypoint an env block binds on its own Worker", () => {
  expect(
    run(
      entrypointWorker({
        env: {
          staging: {
            services: [{ binding: "SELF", service: "beacon-staging", entrypoint: "Foo" }],
          },
          canary: {
            name: "beacon-early",
            services: [{ binding: "SELF", service: "beacon-early", entrypoint: "Bar" }],
          },
        },
      }),
      { max: 1 },
    ),
  ).toStrictEqual([]);

  const diagnostics = run(
    entrypointWorker({
      env: {
        staging: {
          services: [{ binding: "TOP", service: "beacon", entrypoint: "Foo" }],
        },
        canary: {
          name: "beacon-early",
          services: [{ binding: "PEER", service: "beacon-canary", entrypoint: "Bar" }],
        },
      },
    }),
    { max: 1 },
  );

  expect(diagnostics).toHaveLength(1);
  expect(diagnostics[0]?.message).toContain("exports 3 names");
});
