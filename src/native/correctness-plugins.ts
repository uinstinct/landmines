import type { RuleName } from "../registry.js";

export const correctnessPlugins: Partial<Record<RuleName, URL>> = {
  noConditionalExpect: new URL("./native/noConditionalExpect.js", import.meta.url),
  noProjectMaxWorkers: new URL("./native/noProjectMaxWorkers.js", import.meta.url),
  noSelfContainerQuery: new URL("./native/noSelfContainerQuery.js", import.meta.url),
  noSilentCatch: new URL("./native/noSilentCatch.js", import.meta.url),
  noStaleRenderAssertion: new URL("./native/noStaleRenderAssertion.js", import.meta.url),
  strictMsw: new URL("./native/strictMsw.js", import.meta.url),
};
