import { registerDiagnostic, type JsAstElement, type CodeFix, type TriviaPiece, type Rule } from "@biomejs/runtime/plugin";

export interface NativeOptions {
  max?: number;
  allow?: Record<string, number> | string[];
  publicApi?: string[];
}

export interface NativeSetting {
  severity: "warn" | "error";
  options: NativeOptions;
  root?: string;
  cwd?: string;
  packageRoots?: readonly string[];
  paddingEdits?: boolean;
}

export const roots = ["JS_MODULE", "JS_SCRIPT", "TS_DECLARATION_MODULE"] as const;

export function normalized(path: string): string {
  return path.replaceAll("\\", "/").replace(/^\.\//u, "");
}

export function allowance(path: string, options: NativeOptions) {
  const allow = options.allow;
  if (!allow || Array.isArray(allow)) return;
  return Object.entries(allow).find(([key]) => path === key || path.endsWith(`/${key}`));
}

export function reporter(name: string, setting: NativeSetting) {
  return (target: JsAstElement | TriviaPiece, message: string, fix?: CodeFix) =>
    registerDiagnostic(target, setting.severity === "warn" ? "warning" : "error", `landmines/${name}: ${message}`, fix);
}

export function absoluteFile(path: string, setting: NativeSetting) {
  const file = normalized(path);
  if (/^(?:[A-Za-z]:\/|\/)/u.test(file)) return file;
  return setting.cwd ? `${normalized(setting.cwd)}/${file}` : file;
}

export function projectFile(path: string, setting: NativeSetting) {
  const absolute = absoluteFile(path, setting);
  const root = setting.root && normalized(setting.root);
  return root && absolute.startsWith(`${root}/`) ? absolute.slice(root.length + 1) : absolute;
}

const installedRoot = new Error().stack?.match(/\(([^\r\n]+?)[/\\]node_modules[/\\]/u)?.[1]?.replaceAll("\\", "/");

async function loadEditorRules() {
  if (!installedRoot) return;
  try {
    const path = `${installedRoot}/landmines.config.js`;
    const config = await import(path);
    return config.default?.rules as Record<string, "off" | "warn" | "error" | ["warn" | "error", NativeOptions]> | undefined;
  } catch (error) {
    if (error instanceof Error && error.message === "module not found") return;
    throw error;
  }
}

const editorRules = await loadEditorRules();

export function editorRule<N extends JsAstElement, C>(
  name: string,
  defaultSeverity: NativeSetting["severity"],
  configure: (setting: NativeSetting) => Rule<N, C>,
): Rule<N, C> {
  const override = editorRules?.[name];
  const [severity, options] = Array.isArray(override) ? override : [override, {}];
  const rule = configure({
    severity: severity === "warn" || severity === "error" ? severity : defaultSeverity,
    options,
    root: installedRoot,
  });
  return severity === "off" ? { ...rule, run() {} } : rule;
}
