import { readFileSync } from "node:fs";
import { posix, relative } from "node:path";
import type { ManifestRule } from "../compat.js";
import { z } from "zod";


const manifestSchema = z.object({ exports: z.json().optional() });

function unrestrictedSourceExports(
  value: z.infer<typeof manifestSchema>["exports"],
) {
  const pending = [value];
  const violations = new Set<string>();

  while (pending.length > 0) {
    const current = pending.pop();
    const target = z.string().safeParse(current);

    if (target.success) {
      if (
        /^(?:src\/)?\*(?:\.[cm]?[jt]sx?)?$/u.test(posix.normalize(target.data))
      ) {
        violations.add(target.data);
      }

      continue;
    }

    const array = z.array(z.json()).safeParse(current);

    if (array.success) {
      pending.push(...array.data);

      continue;
    }

    const object = z.record(z.string(), z.json()).safeParse(current);

    if (object.success) {
      pending.push(...Object.values(object.data));
    }
  }

  return [...violations];
}

export const packageExports: ManifestRule = {
  meta: {
    type: "problem",
    schema: [],
    docs: {
      description:
        "Declare intentional package interfaces instead of unrestricted source exports.",
    },
    messages: {
      unrestricted:
        "{{manifest}} exposes arbitrary implementation files through {{targets}}. Declare explicit entrypoints or named public namespaces in package.json.",
    },
  },
  inspect(context, path) {
    const manifest = manifestSchema.parse(
      JSON.parse(readFileSync(path, "utf8")),
    );

    const targets = unrestrictedSourceExports(manifest.exports);

    if (targets.length > 0) {
      context.report({
        file: path,
        messageId: "unrestricted",
        data: { manifest: relative(context.cwd, path), targets: targets.join(", ") },
      });
    }
  },
};
