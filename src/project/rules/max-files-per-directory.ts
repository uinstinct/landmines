import { dirname, relative } from "node:path";
import { defineRule } from "../compat.js";

import {
  isSourceFile,
  isGeneratedPath,
  isTestFile,
  sizePolicy,
  sizeSchema,
} from "../lib/size-policy.js";

export const maxFilesPerDirectory = defineRule({
  meta: {
    type: "suggestion",
    schema: sizeSchema,
    docs: {
      description:
        "Limit the source files that sit directly in one directory (tests and generated files excluded).",
    },
    messages: {
      many: "{{directory}} holds {{count}} source files directly (limit {{max}}). Group them into subdirectories by responsibility.",
      grown:
        "{{directory}} grew to {{count}} source files; its allowlist entry permits {{allowed}}. Split the directory instead of raising the entry.",
      stale:
        "{{directory}} now holds {{count}} source files; lower its max-files-per-directory entry from {{allowed}} to {{count}}, or remove it at or below {{max}}.",
    },
  },
  create(context) {
    return {
      Program(program) {
        const filename = context.physicalFilename;

        if (!isSourceFile(filename)) {
          return;
        }

        const directory = dirname(filename);

        const linted = context.files.filter(
          (file) => dirname(file) === directory && isSourceFile(file) &&
            !isTestFile(file) && !isGeneratedPath(file),
        );
        if (linted[0] !== filename) return;

        const policy = sizePolicy(context, 20, "directory");
        const count = linted.length;

        const data = {
          directory: policy.path ?? (relative(context.cwd, directory) || "."),
          count: String(count),
          max: String(policy.max),
          allowed: String(policy.allowed),
        };

        if (policy.allowed === undefined) {
          if (count > policy.max) {
            context.report({ node: program, messageId: "many", data });
          }

          return;
        }

        if (count > policy.allowed) {
          context.report({ node: program, messageId: "grown", data });
        } else if (count < policy.allowed) {
          context.report({ node: program, messageId: "stale", data });
        }
      },
    };
  },
});
