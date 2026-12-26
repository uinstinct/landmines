import { expect, test } from "vitest";
import { checkRule } from "./fixtures.js";

const files = {
  ".git/HEAD": "ref: refs/heads/main\n",
  ".github/actions/verify/check.py": "pass",
  ".github/actions/verify/action.yml": "name: verify",
  ".github/workflows/build.yml": "name: build",
  ".github/check.ts": "export {};",
  ".github/scripts/verify.sh": "true",
  "src/index.ts": "export {};",
};

test("attributes each forbidden GitHub script to its own file", () => {
  expect(checkRule("noGithubScripts", files, {}, []).map(({ file }) => file)).toEqual([
    ".github/actions/verify/check.py", ".github/check.ts", ".github/scripts/verify.sh",
  ]);
});

test("limits GitHub findings to selected paths and applies rule ignores to scripts", () => {
  expect(checkRule("noGithubScripts", files, {
    ignore: [".github/**/*.sh"],
  }, [".github/scripts", "src/index.ts"])).toEqual([]);
  expect(checkRule("noGithubScripts", files, {}, ["src/index.ts"])).toEqual([]);
  expect(checkRule("noGithubScripts", files, {}, [".github/actions/verify/check.py"])).toHaveLength(1);
});
