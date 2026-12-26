import { z } from "zod";
import type { RuleName } from "./registry.js";

const positiveInteger = z.int().positive();
const allow = z.record(z.string(), positiveInteger).optional();
const allowlist = { allow };
const size = { allow, max: positiveInteger.optional() };
const strings = z.array(z.string()).optional();
const pattern = z.string().refine((value) => {
  try {
    new RegExp(value, "u");
    return true;
  } catch {
    return false;
  }
}, "Expected a valid regular expression");

// Upstream 0.5.0 option fields. Project Rule ignores are handled by settings.
export const ruleOptionFields: Partial<Record<RuleName, z.ZodRawShape>> = {
  declaredTestInputs: allowlist,
  maxExportsPerModule: size,
  maxFileLines: size,
  maxFilesPerDirectory: size,
  noColdImportInTest: allowlist,
  noColdStartInTest: {
    allow,
    harnessModules: strings,
    builders: z.array(z.strictObject({ from: z.string(), name: z.string() })).optional(),
  },
  noComments: {
    publicApi: z.array(pattern).optional(),
    allow: z.array(z.string().min(1)).optional(),
  },
  noConditionalExpect: allowlist,
  noFixedSleep: { allow, runNow: strings },
  noFlakeMasking: allowlist,
  noImportedMutation: allowlist,
  noInlineHexEncoding: allowlist,
  noParameterBranch: allowlist,
  noPrefixCluster: allowlist,
  noScriptsDirectory: allowlist,
  noSharedSignal: allowlist,
  noSilentCatch: allowlist,
  noStylingClassAssertion: allowlist,
  noTestDoubles: {
    allow,
    appFactories: z.array(z.strictObject({ from: z.string().min(1), name: z.string().min(1) })).optional(),
  },
  noUnsignaledPoll: allowlist,
  packageScripts: { allow, names: strings },
  strictMsw: allowlist,
  testDirOnlyCrossFunctional: { allow, crossFunctional: z.array(pattern).optional() },
};
