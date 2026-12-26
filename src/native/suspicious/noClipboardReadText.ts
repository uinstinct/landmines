import { ast, defineRule } from "@biomejs/runtime/plugin";
import { identifier, memberName, unwrap } from "../correctness/correctness-helpers.js";
import { report } from "../correctness/correctness-settings-helpers.js";
import { memberObject } from "./suspicious-helpers.js";

export const noClipboardReadText = defineRule({
  query: ast("JS_STATIC_MEMBER_EXPRESSION", "JS_COMPUTED_MEMBER_EXPRESSION"),
  run(node, context) {
    if (!/\.browser\.test\.[cm]?[jt]sx?$/u.test(context.filePath) || memberName(node) !== "readText") return;
    const clipboard = unwrap(node.object);
    if (memberName(clipboard) !== "clipboard") return;
    const navigator = memberObject(clipboard);
    const global = identifier(memberObject(navigator));
    if (identifier(navigator) === "navigator" ||
        (memberName(navigator) === "navigator" && (global === "window" || global === "globalThis"))) {
      report("noClipboardReadText", context, node,
        "navigator.clipboard.readText() reads the Chromium context's clipboard, which every parallel browser test file in this project shares, so a sibling file's copy between the write and this read wins. Assert the copy through the vi.spyOn(navigator.clipboard, 'writeText') call and its resolved result instead.");
    }
  },
});
