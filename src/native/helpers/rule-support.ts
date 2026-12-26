import { registerDiagnostic, type AnyJsAstNode, type JsAstElement, type TriviaPiece } from "@biomejs/runtime/plugin";
import type { RuleName, Severity } from "../../registry.js";

export interface NativeRuleOptions {
  max?: number;
  allow?: Record<string, number> | string[];
  publicApi?: string[];
  appFactories?: { name: string; from: string }[];
}

/** What Check tells a Native Rule. Its generated wrapper sets this before loading the rule. */
export interface CheckSetting {
  severity: Severity;
  options: NativeRuleOptions;
  root: string;
  /** Folder Biome runs in, which relative file paths start from. */
  cwd: string;
  /** Project-relative folders that hold a package manifest, deepest first. */
  packageRoots?: readonly string[];
  /** Report each padding edit as data instead of the usual message. */
  paddingEdits?: boolean;
}

type EditorRule = "off" | Severity | [Severity, NativeRuleOptions];

const host = globalThis as { landminesSetting?: CheckSetting; module?: { exports?: unknown } };

// Biome does not expose the project root to plugins. For editor use, locate
// settings above the first node_modules in the installed plugin's own path.
const installedRoot = new Error().stack?.match(/\(([^\r\n]+?)[/\\]node_modules[/\\]/u)?.[1]?.replaceAll("\\", "/");

async function loadEditorRules(): Promise<Partial<Record<RuleName, EditorRule>> | undefined> {
  if (!installedRoot || host.landminesSetting) return;
  // Biome's engine has only ES modules. This lets a settings file use module.exports too.
  const module: { exports?: unknown } = {};
  host.module = module;
  try {
    const path = `${installedRoot}/landmines.config.js`;
    const settings = (await import(path)).default ?? module.exports;
    return settings?.rules;
  } catch (error) {
    if (error instanceof Error && error.message === "module not found") return;
    throw error;
  } finally {
    delete host.module;
  }
}

const editorRules = await loadEditorRules();

function normalized(path: string) {
  return path.replaceAll("\\", "/").replace(/^\.\//u, "");
}

/** Settings, paths and reporting for one Native Rule, both in Check and in a user's own Biome config. */
export function ruleSupport(name: RuleName, defaultSeverity: Severity = "error") {
  const check = host.landminesSetting;
  const editor = editorRules?.[name];
  const [editorSeverity = defaultSeverity, editorOptions = {}] = Array.isArray(editor) ? editor : [editor];
  const severity = check?.severity ?? editorSeverity;
  const options = check?.options ?? editorOptions;
  const root = check?.root ?? installedRoot;

  function absoluteFile(filePath: string) {
    const file = normalized(filePath);
    if (/^(?:[A-Za-z]:\/|\/)/u.test(file)) return file;
    return check ? `${normalized(check.cwd)}/${file}` : file;
  }

  function projectFile(filePath: string) {
    const file = absoluteFile(filePath);
    const prefix = root && `${normalized(root)}/`;
    return prefix && file.startsWith(prefix) ? file.slice(prefix.length) : file;
  }

  /** The allowlist entry for a file, as its key and count. */
  function allowance(filePath: string) {
    const { allow } = options;
    if (!allow || Array.isArray(allow)) return;
    const file = absoluteFile(filePath);
    return Object.entries(allow).find(([key]) => file === key || file.endsWith(`/${key}`));
  }

  function report(target: JsAstElement | TriviaPiece, message: string) {
    if (severity === "off") return;
    registerDiagnostic(target, severity === "warn" ? "warning" : "error", `landmines/${name}: ${message}`);
  }

  /** Report each violation unless the file's allowlist entry permits exactly this many. */
  function reportCount(
    filePath: string,
    file: AnyJsAstNode,
    violations: readonly AnyJsAstNode[],
    message: string | ((target: AnyJsAstNode) => string),
    subject: string,
  ) {
    const [path, count] = allowance(filePath) ?? ["", 0];
    const actual = violations.length;
    if (actual < count) {
      report(file, `This file now has ${actual} ${subject}; lower its ${name} allowlist entry for ${path} in landmines.config.js to ${actual}, or remove the entry at 0.`);
    } else if (actual > count) {
      for (const node of violations) report(node, typeof message === "string" ? message : message(node));
    }
  }

  return {
    options,
    packageRoots: check?.packageRoots ?? [],
    paddingEdits: check?.paddingEdits ?? false,
    absoluteFile, projectFile, allowance, report, reportCount,
  };
}
