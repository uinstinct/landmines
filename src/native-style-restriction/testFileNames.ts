import { ast, defineRule } from "@biomejs/runtime/plugin";
import { projectFile, editorRule, reporter, roots, type NativeSetting } from "./support.js";

// Suffix patterns from @interfere/landmines 0.5.0 (MIT).
const extension = String.raw`\.[cm]?[jt]sx?$`;
const misnamedTest = new RegExp(String.raw`\.(?:spec|specs|tests)${extension}`, "u");
const fixtureWord = new RegExp(String.raw`(?:^|[-_.])fixtures?${extension}`, "u");
const namedFixture = new RegExp(String.raw`.\.fixture${extension}`, "u");
const misnamedHelper = new RegExp(
  String.raw`\.(?:test-helpers?|test-util|testutils?|test-utilities|helpers?|mocks?|stubs?|harness)${extension}`, "u",
);

export function configure(setting: NativeSetting) {
  const report = reporter("testFileNames", setting);
  return defineRule({
    query: ast(...roots),
    run(root, { filePath }) {
      const path = projectFile(filePath, setting);
      const owner = setting.packageRoots?.find((directory) => path.startsWith(`${directory}/`));
      const segments = (owner ? path.slice(owner.length + 1) : path).split("/");
      const filename = segments.pop()!;
      if (misnamedTest.test(filename)) {
        report(root, "Name test files <subject>.test.ts, adding a runtime infix such as .browser.test.tsx when a Vitest project needs one.");
      } else if (fixtureWord.test(filename) && !namedFixture.test(filename)) {
        report(root, "Name test data <subject>.fixture.ts.");
      } else if (misnamedHelper.test(filename)) {
        report(root, "Name test helpers, harnesses and mocks <subject>.test-utils.ts.");
      }

      const misplaced = segments.find((part) => part === "tests" || part === "__tests__");
      if (misplaced) report(root, `Put tests in a test directory, not ${misplaced}.`);
    },
  });
}

export const testFileNames = editorRule("testFileNames", "error", configure);
