import { registerDiagnostic, type AnyJsAstNode, type RuleContext } from "@biomejs/runtime/plugin";
import type { RuleName } from "../../registry.js";

type AllowlistName = "noConditionalExpect" | "noSilentCatch" | "strictMsw" |
  "noFlakeMasking" | "noImportedMutation" | "noParameterBranch" | "noSharedSignal" |
  "noStylingClassAssertion" | "noTestDoubles" | "noUnsignaledPoll";
type NativeRuleOptions = { allow?: Record<string, number>; appFactories?: { name: string; from: string }[] };

type NativeRuleContext = RuleContext & {
  landminesRoot?: string;
  landminesOptions?: NativeRuleOptions;
};

type EditorSettings = {
  rules?: Partial<Record<RuleName, "off" | "warn" | "error" | ["warn" | "error", NativeRuleOptions]>>;
};

// Biome does not expose the project root to plugins. For editor use, locate
// settings above the first node_modules in the installed plugin's own path.
const installedRoot = new Error().stack?.match(/\(([^\r\n]+?)[/\\]node_modules[/\\]/u)?.[1]?.replaceAll("\\", "/");

async function loadEditorSettings(): Promise<EditorSettings | undefined> {
  if (!installedRoot) return;
  try {
    const file = `${installedRoot}/landmines.config.js`;
    return (await import(file)).default;
  } catch (error) {
    if (error instanceof Error && error.message === "module not found") return;
    throw error;
  }
}

const editorSettings = await loadEditorSettings();

export function correctnessFilename(context: NativeRuleContext) {
  const path = context.filePath.replaceAll("\\", "/");
  const root = context.landminesRoot ?? installedRoot;
  return root && path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;
}

function editorSetting(context: NativeRuleContext, name: RuleName) {
  return context.landminesRoot ? undefined : editorSettings?.rules?.[name];
}

export function nativeOptions(context: NativeRuleContext, name: RuleName) {
  const setting = editorSetting(context, name);
  return context.landminesOptions ?? (Array.isArray(setting) ? setting[1] : undefined);
}

export function report(name: RuleName, context: NativeRuleContext, target: AnyJsAstNode, message: string) {
  const setting = editorSetting(context, name);
  const severity = Array.isArray(setting) ? setting[0] : setting;
  if (severity === "off") return;
  registerDiagnostic(target, severity === "warn" ? "warning" : "error", `landmines/${name}: ${message}`);
}

export function reportCount(
  name: AllowlistName,
  context: NativeRuleContext,
  root: AnyJsAstNode,
  violations: readonly AnyJsAstNode[],
  message: string | ((target: AnyJsAstNode) => string),
  subject: string,
) {
  const filename = correctnessFilename(context);
  const setting = editorSetting(context, name);
  if (setting === "off") return;
  const options = nativeOptions(context, name);
  const [path, count] = Object.entries(options?.allow ?? {}).find(
    ([path]) => filename === path || filename.endsWith(`/${path}`),
  ) ?? ["", 0];
  if (violations.length < count) {
    const actual = violations.length;
    report(name, context, root, `This file now has ${actual} ${subject}; lower its ${name} allowlist entry for ${path} in landmines.config.js to ${actual}, or remove the entry at 0.`);
  } else if (violations.length > count) {
    for (const node of violations) report(name, context, node, typeof message === "string" ? message : message(node));
  }
}
