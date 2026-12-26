import { readdirSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import type { DirectoryRule } from "../compat.js";

import { allowlistSchema } from "../lib/allowlist.js";
import { gitIgnores } from "../lib/git-ignores.js";
import { isGeneratedPath } from "../lib/size-policy.js";
import { allowances, isEntryFor } from "./allowance.js";

const minimum = 3;
const moduleFile = /\.(?:[cm]?[jt]sx?|tf|hcl|go|rs|py|php|sql|sh)$/u;
const lintedFile = /\.[cm]?[jt]sx?$/u;
const routes = /\/src\/routes(?:\/|$)/u;
const testDirectories = new Set(["test", "tests", "__tests__"]);

const verbs = new Set([
  "add",
  "apply",
  "archive",
  "assert",
  "authenticate",
  "build",
  "check",
  "compute",
  "create",
  "delete",
  "ensure",
  "fetch",
  "format",
  "from",
  "get",
  "has",
  "is",
  "link",
  "list",
  "load",
  "make",
  "mark",
  "merge",
  "no",
  "parse",
  "prepare",
  "read",
  "record",
  "remove",
  "render",
  "resolve",
  "restore",
  "run",
  "seed",
  "send",
  "set",
  "subscribe",
  "sync",
  "to",
  "unlink",
  "unsubscribe",
  "update",
  "use",
  "verify",
  "with",
  "wrap",
  "write",
]);

function moduleName(file: string) {
  return file.slice(0, file.indexOf("."));
}

function singular(name: string) {
  return name
    .toLowerCase()
    .replace(/^[-_$]/u, "")
    .replace(/ies$/u, "y")
    .replace(/s$/u, "");
}

function stutters(directory: string, stem: string) {
  const name = singular(stem);

  return directory
    .split("/")
    .filter((part) => !testDirectories.has(part))
    .slice(-3)
    .some((part) => singular(part).split("-").includes(name));
}

function clusters(directory: string, files: readonly string[]) {
  const modules = new Set(files.map((file) => moduleName(file)));
  const stems = new Map<string, Set<string>>();

  for (const name of modules) {
    if (name.indexOf("-") > 0) {
      const stem = name.slice(0, name.indexOf("-"));

      stems.set(stem, new Set([...(stems.get(stem) ?? []), name]));
    }
  }

  return new Map(
    [...stems].flatMap(([stem, prefixed]) =>
      prefixed.size >= minimum &&
      !verbs.has(stem) &&
      !stutters(directory, stem) &&
      files.some(
        (file) =>
          lintedFile.test(file) &&
          (prefixed.has(moduleName(file)) || moduleName(file) === stem),
      )
        ? [[stem, prefixed.size + (modules.has(stem) ? 1 : 0)] as const]
        : [],
    ),
  );
}

export const noPrefixCluster: DirectoryRule = {
  meta: {
    type: "suggestion",
    schema: allowlistSchema,
    docs: {
      description: `Group ${minimum} or more sibling modules that share a <prefix>- stem into a folder.`,
    },
    messages: {
      cluster:
        "{{count}} modules in {{directory}} share the {{stem}}- prefix. Group them in a {{stem}}/ folder.",
      grown:
        "{{cluster}} grew to {{count}} modules; its noPrefixCluster allowlist entry permits {{allowed}}. Group them in a {{stem}}/ folder instead of raising the entry.",
      stale:
        "{{cluster}} now has {{count}} modules; lower its noPrefixCluster allowlist entry from {{allowed}} to {{count}}.",
      resolved:
        "{{cluster}} is no longer a prefix cluster; remove its noPrefixCluster allowlist entry.",
    },
  },
  recursive: false,
  directoryOf: (filename) => dirname(filename),
  inspect(context) {
    const directory = context.directory.replaceAll("\\", "/");

    if (routes.test(directory)) {
      return;
    }

    const files = context.files
      .filter((file) => moduleFile.test(file))
      .map((file) => basename(file));

    const reporter = files.find(
      (file) =>
        lintedFile.test(file) &&
        !/\.d\.[cm]?ts$/u.test(file) &&
        !isGeneratedPath(file),
    );

    if (reporter === undefined) {
      return;
    }

    const file = join(context.directory, reporter);

    const otherModules = readdirSync(directory, { withFileTypes: true })
      .filter(({ name }) => moduleFile.test(name) && !lintedFile.test(name))
      .filter((entry) => entry.isFile() && !gitIgnores(context.cwd, join(directory, entry.name)))
      .map(({ name }) => name);
    const counts = clusters(directory, [...files, ...otherModules]);

    const listed = new Map(
      allowances(context).flatMap(([entry, allowed]) => {
        const stem = /(?<stem>[^/]+)-\*$/u.exec(entry)?.groups?.["stem"];

        return stem !== undefined &&
          isEntryFor(context.cwd, `${directory}/${stem}-*`, entry)
          ? [[stem, { entry, allowed }] as const]
          : [];
      }),
    );

    for (const stem of new Set([...counts.keys(), ...listed.keys()])) {
      const count = counts.get(stem) ?? 0;
      const allowed = listed.get(stem)?.allowed;

      const data = {
        cluster: listed.get(stem)?.entry ?? `${directory}/${stem}-*`,
        directory: relative(context.cwd, directory) || ".",
        stem,
        count: String(count),
        allowed: String(allowed),
      };

      if (allowed === undefined) {
        context.report({ file, messageId: "cluster", data });
      } else if (count > allowed) {
        context.report({ file, messageId: "grown", data });
      } else if (count === 0) {
        context.report({ file, messageId: "resolved", data });
      } else if (count < allowed) {
        context.report({ file, messageId: "stale", data });
      }
    }
  },
};
