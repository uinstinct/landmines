import { registerDiagnostic, type AnyJsAstNode, type RuleContext } from "@biomejs/runtime/plugin";

type AllowlistName = "noConditionalExpect" | "noSilentCatch" | "strictMsw";
type CorrectnessName = AllowlistName | "noProjectMaxWorkers" | "noSelfContainerQuery" | "noStaleRenderAssertion";
type CorrectnessContext = RuleContext & {
  landminesRoot?: string;
  landminesOptions?: { allow?: Record<string, number> };
};

type EditorSettings = {
  rules?: Partial<Record<CorrectnessName, "off" | "warn" | "error" | ["warn" | "error", { allow?: Record<string, number> }]>>;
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

export function correctnessFilename(context: CorrectnessContext) {
  const path = context.filePath.replaceAll("\\", "/");
  const root = context.landminesRoot ?? installedRoot;
  return root && path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;
}

function editorSetting(context: CorrectnessContext, name: CorrectnessName) {
  return context.landminesRoot ? undefined : editorSettings?.rules?.[name];
}

export function report(name: CorrectnessName, context: CorrectnessContext, target: AnyJsAstNode, message: string) {
  const setting = editorSetting(context, name);
  const severity = Array.isArray(setting) ? setting[0] : setting;
  if (severity === "off") return;
  registerDiagnostic(target, severity === "warn" ? "warning" : "error", `landmines/${name}: ${message}`);
}

export function reportCount(
  name: AllowlistName,
  context: CorrectnessContext,
  root: AnyJsAstNode,
  violations: readonly AnyJsAstNode[],
  message: string,
  subject: string,
) {
  const filename = correctnessFilename(context);
  const setting = editorSetting(context, name);
  if (setting === "off") return;
  const options = context.landminesOptions ?? (Array.isArray(setting) ? setting[1] : undefined);
  const [path, count] = Object.entries(options?.allow ?? {}).find(
    ([path]) => filename === path || filename.endsWith(`/${path}`),
  ) ?? ["", 0];
  if (violations.length < count) {
    const actual = violations.length;
    report(name, context, root, `This file now has ${actual} ${subject}; lower its ${name} allowlist entry for ${path} in landmines.config.js to ${actual}, or remove the entry at 0.`);
  } else if (violations.length > count) {
    for (const node of violations) report(name, context, node, message);
  }
}
