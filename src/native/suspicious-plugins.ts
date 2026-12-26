import type { RuleName } from "../registry.js";

export const suspiciousPlugins: Partial<Record<RuleName, URL>> = {
  noClipboardReadText: new URL("./native/suspicious/noClipboardReadText.js", import.meta.url),
  noTestDoubles: new URL("./native/suspicious/noTestDoubles.js", import.meta.url),
  noFlakeMasking: new URL("./native/suspicious/noFlakeMasking.js", import.meta.url),
  noUnsignaledPoll: new URL("./native/suspicious/noUnsignaledPoll.js", import.meta.url),
  noElapsedTimeBound: new URL("./native/suspicious/noElapsedTimeBound.js", import.meta.url),
  noParameterBranch: new URL("./native/suspicious/noParameterBranch.js", import.meta.url),
  noImportedMutation: new URL("./native/suspicious/noImportedMutation.js", import.meta.url),
  noSharedSignal: new URL("./native/suspicious/noSharedSignal.js", import.meta.url),
  noStylingClassAssertion: new URL("./native/suspicious/noStylingClassAssertion.js", import.meta.url),
};
