import { relative } from "node:path";
import type { Context } from "../compat.js";
import { z } from "zod";

const allowanceOptions = z
  .tuple([
    z.looseObject({ allow: z.record(z.string(), z.int().min(1)).optional() }),
  ])
  .or(z.tuple([]));

export function allowances(context: Pick<Context, "options">) {
  const [options] = allowanceOptions.parse(context.options);

  return Object.entries(options?.allow ?? {});
}

export function isEntryFor(cwd: string, path: string, entry: string) {
  return relative(cwd, path).replaceAll("\\", "/") === entry;
}
