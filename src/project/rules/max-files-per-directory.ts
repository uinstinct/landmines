import { dirname, relative } from "node:path";
import type { DirectoryRule } from "../compat.js";

import {
  isSourceFile,
  isGeneratedPath,
  isTestFile,
  sizePolicy,
  sizeSchema,
} from "../lib/size-policy.js";

export const maxFilesPerDirectory: DirectoryRule = {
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
        "{{directory}} now holds {{count}} source files; lower its maxFilesPerDirectory entry from {{allowed}} to {{count}}, or remove it at or below {{max}}.",
    },
  },
  recursive: false,
  directoryOf: (filename) => dirname(filename),
  inspect(context) {
    const linted = context.files.filter(
      (file) => isSourceFile(file) && !isTestFile(file) && !isGeneratedPath(file),
    );
    const [file] = linted;
    if (file === undefined) return;

    const policy = sizePolicy({ options: context.options, physicalFilename: file }, 20, "directory");
    const count = linted.length;

    const data = {
      directory: policy.path ?? (relative(context.cwd, context.directory) || "."),
      count: String(count),
      max: String(policy.max),
      allowed: String(policy.allowed),
    };

    if (policy.allowed === undefined) {
      if (count > policy.max) {
        context.report({ file, messageId: "many", data });
      }

      return;
    }

    if (count > policy.allowed) {
      context.report({ file, messageId: "grown", data });
    } else if (count < policy.allowed) {
      context.report({ file, messageId: "stale", data });
    }
  },
};
