export const upstreamBaseline = "0.5.0";
export const categories = ["correctness", "suspicious", "pedantic", "style", "restriction"] as const;
export const presets = ["recommended", ...categories, "all"] as const;
export type Category = (typeof categories)[number];
export type Preset = (typeof presets)[number];
export type Severity = "warn" | "error";
export type RuleKind = "native" | "project";
export const release = "0.2.0" as const;
type Release = "0.1.0" | "0.2.0";

function rule(
  upstreamName: string,
  category: Category,
  severity: Severity,
  kind: RuleKind,
  since: Release,
  description: string,
) {
  return { upstreamName, category, severity, kind, since, description };
}

// Rule metadata from @interfere/landmines 0.5.0. See LICENSE.
export const ruleRegistry = {
  noConditionalExpect: rule("no-conditional-expect", "correctness", "error", "native", "0.1.0",
    "Disallow conditional assertions, including inside test fakes."),
  noProjectMaxWorkers: rule("no-project-max-workers", "correctness", "error", "native", "0.1.0",
    "Reject ignored maxWorkers settings inside named Vitest projects."),
  noSelfContainerQuery: rule("no-self-container-query", "correctness", "error", "native", "0.1.0",
    "Disallow container query variants on the element that declares the container."),
  noSilentCatch: rule("no-silent-catch", "correctness", "error", "native", "0.1.0",
    "Disallow an empty rejection handler on a discarded promise; handle or record the rejection."),
  noStaleRenderAssertion: rule("no-stale-render-assertion", "correctness", "error", "native", "0.1.0",
    "Require a rendered hook value to be polled, not read synchronously after a poll on other state."),
  strictMsw: rule("strict-msw", "correctness", "error", "native", "0.1.0",
    "Fail tests on requests that no MSW handler covers instead of letting them reach the network."),
  declaredTestInputs: rule("declared-test-inputs", "pedantic", "warn", "project", "0.2.0",
    "Keep package tests to their own package's files: a read outside the package is invisible to Vitest --changed and widens the package's Turbo inputs. Allowlisted files must still declare each read as a Turbo test input."),
  maxExportsPerModule: rule("max-exports-per-module", "pedantic", "warn", "project", "0.1.0",
    "Limit the number of names a module exports (tests and generated files excluded). A Cloudflare Worker's wrangler main does not count the classes and entrypoints its wrangler config binds."),
  maxFileLines: rule("max-file-lines", "pedantic", "warn", "native", "0.1.0",
    "Limit the length of a source file (tests and generated files excluded)."),
  maxFilesPerDirectory: rule("max-files-per-directory", "pedantic", "warn", "project", "0.2.0",
    "Limit the source files that sit directly in one directory (tests and generated files excluded)."),
  noPrefixCluster: rule("no-prefix-cluster", "pedantic", "warn", "project", "0.2.0",
    "Group 3 or more sibling modules that share a <prefix>- stem into a folder."),
  colocatedTests: rule("colocated-tests", "restriction", "error", "project", "0.2.0",
    "Keep unit tests beside their implementation; its local test/ directory holds only end-to-end, integration and Worker runtime suites."),
  noComments: rule("no-comments", "restriction", "error", "native", "0.1.0",
    "Allow only functional directives, single-line comments with an allowed prefix such as WARNING:, and exported public API TSDoc."),
  noGithubScripts: rule("no-github-scripts", "restriction", "error", "project", "0.2.0",
    "Keep Python, TypeScript, and shell script files out of .github."),
  noScriptsDirectory: rule("no-scripts-directory", "restriction", "error", "project", "0.2.0",
    "Keep code out of scripts folders: use the framework, vendor CLI or maintained GitHub Action that owns the job, or put the code in the package that owns it."),
  packageExports: rule("package-exports", "restriction", "error", "project", "0.2.0",
    "Declare intentional package interfaces instead of unrestricted source exports."),
  packageScripts: rule("package-scripts", "restriction", "warn", "project", "0.2.0",
    "Keep package.json scripts to standard task names that call a tool, not bespoke names or TypeScript files run with bun or node."),
  testDirOnlyCrossFunctional: rule("test-dir-only-cross-functional", "restriction", "error", "project", "0.2.0",
    "Keep test directories for cross-functional suites: end-to-end, integration, Worker runtime and black-box tests."),
  testFileNames: rule("test-file-names", "restriction", "error", "native", "0.1.0",
    "Name tests, fixtures and test helpers with the repository's suffixes."),
  noExplicitReturnTypes: rule("no-explicit-return-types", "style", "warn", "native", "0.1.0",
    "Infer return types on function implementations."),
  noInlineHexEncoding: rule("no-inline-hex-encoding", "style", "warn", "native", "0.1.0",
    "Disallow per-byte toString(16).padStart(2, '0') hex encoding; use Uint8Array.prototype.toHex() or one shared helper."),
  paddingBetweenStatements: rule("padding-between-statements", "style", "warn", "native", "0.1.0",
    "Require blank lines between statements outside compact declaration, assertion, assignment, import and overload groups."),
  noClipboardReadText: rule("no-clipboard-read-text", "suspicious", "error", "native", "0.1.0",
    "Disallow navigator.clipboard.readText() in browser-mode test files, which share one Chromium clipboard across parallel iframes."),
  noColdImportInTest: rule("no-cold-import-in-test", "suspicious", "error", "project", "0.1.0",
    "Keep the first, cold dynamic import of a module outside test assertion budgets."),
  noColdStartInTest: rule("no-cold-start-in-test", "suspicious", "error", "project", "0.1.0",
    "Keep process and runtime cold starts outside test assertion budgets."),
  noElapsedTimeBound: rule("no-elapsed-time-bound", "suspicious", "error", "native", "0.1.0",
    "Assert deadline ordering instead of elapsed wall-clock upper bounds."),
  noFixedSleep: rule("no-fixed-sleep", "suspicious", "error", "project", "0.1.0",
    "Disallow awaiting a fixed real-time sleep in a test or hook body, and Playwright's timed waits anywhere."),
  noFlakeMasking: rule("no-flake-masking", "suspicious", "error", "native", "0.1.0",
    "Fix flaky tests at their cause instead of retrying them or raising their timeouts."),
  noImportedMutation: rule("no-imported-mutation", "suspicious", "error", "native", "0.1.0",
    "Inject test values through options or bindings instead of assigning to, defining or deleting properties of an imported module's object."),
  noParameterBranch: rule("no-parameter-branch", "suspicious", "error", "native", "0.1.0",
    "Keep parameterised test expectations in the case table."),
  noSharedSignal: rule("no-shared-signal", "suspicious", "error", "native", "0.1.0",
    "Disallow storing an AbortSignal.timeout at module or describe scope of a test file, and sharing one AbortController across its tests."),
  noStylingClassAssertion: rule("no-styling-class-assertion", "suspicious", "error", "native", "0.1.0",
    "Assert accessible state in browser tests, not the colour-role or visibility classes that style it."),
  noTestDoubles: rule("no-test-doubles", "suspicious", "error", "native", "0.1.0",
    "Keep real implementations in tests; intercept network requests with MSW and allow observation-only spies."),
  noUnsignaledPoll: rule("no-unsignaled-poll", "suspicious", "error", "native", "0.1.0",
    "Disallow expect.poll, vi.waitFor, vi.waitUntil and Testing Library's waitFor on request recorders and spy state, which race a deadline instead of awaiting a signal."),
} as const;

export type RuleName = keyof typeof ruleRegistry;
export const ruleNames = Object.keys(ruleRegistry) as RuleName[];

export function rulesForPreset(preset: Preset): RuleName[] {
  return ruleNames.filter((name) => {
    const rule = ruleRegistry[name];
    if (rule.since > release) return false;
    if (preset === "all") return true;
    if (preset === "recommended") {
      return rule.category === "correctness" || rule.category === "suspicious";
    }
    return rule.category === preset;
  });
}
