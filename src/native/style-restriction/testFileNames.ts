import { ast, defineRule } from "@biomejs/runtime/plugin";
import { roots } from "../helpers/syntax.js";
import { ruleSupport } from "../helpers/rule-support.js";

const rule = ruleSupport("testFileNames");

// Suffix patterns from @interfere/landmines 0.5.0 (MIT).
const extension = String.raw`\.[cm]?[jt]sx?$`;
const misnamedTest = new RegExp(String.raw`\.(?:spec|specs|tests)${extension}`, "u");
const fixtureWord = new RegExp(String.raw`(?:^|[-_.])fixtures?${extension}`, "u");
const namedFixture = new RegExp(String.raw`.\.fixture${extension}`, "u");
const misnamedHelper = new RegExp(
  String.raw`\.(?:test-helpers?|test-util|testutils?|test-utilities|helpers?|mocks?|stubs?|harness)${extension}`, "u",
);

export const testFileNames = defineRule({
  query: ast(...roots),
  run(root, { filePath }) {
    const path = rule.projectFile(filePath);
    const owner = rule.packageRoots.find((directory) => path.startsWith(`${directory}/`));
    const segments = (owner ? path.slice(owner.length + 1) : path).split("/");
    const filename = segments.pop()!;
    if (misnamedTest.test(filename)) {
      rule.report(root, "Name test files <subject>.test.ts, adding a runtime infix such as .browser.test.tsx when a Vitest project needs one.");
    } else if (fixtureWord.test(filename) && !namedFixture.test(filename)) {
      rule.report(root, "Name test data <subject>.fixture.ts.");
    } else if (misnamedHelper.test(filename)) {
      rule.report(root, "Name test helpers, harnesses and mocks <subject>.test-utils.ts.");
    }

    const misplaced = segments.find((part) => part === "tests" || part === "__tests__");
    if (misplaced) rule.report(root, `Put tests in a test directory, not ${misplaced}.`);
  },
});
