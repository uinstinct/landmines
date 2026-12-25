import { z } from "zod";
import {
  type Preset,
  type RuleName,
  type Severity,
  presets,
  release,
  ruleRegistry,
  rulesForPreset,
} from "./registry.js";
import { ruleOptionFields } from "./rule-options.js";

export type RuleSetting = {
  severity: Severity;
  options: Readonly<Record<string, unknown>>;
  ignore: readonly string[];
};

export type ResolvedSettings = {
  presets: readonly Preset[];
  rules: Readonly<Partial<Record<RuleName, RuleSetting>>>;
};

export class SettingsError extends Error {}

const ruleOverrides = z.custom<Record<string, unknown>>((value) => {
  if (typeof value !== "object" || value === null) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}, "Expected an object of rule overrides");

const settingsSchema = z.strictObject({
  presets: z.array(z.enum(presets)).optional(),
  rules: ruleOverrides.optional(),
});
const severitySchema = z.enum(["warn", "error"]);
const ruleValueSchema = z.union([
  z.literal("off"),
  severitySchema,
  z.tuple([severitySchema, z.record(z.string(), z.unknown())]),
]);
const ignorePatterns = z.array(z.string().min(1)).optional();

function resolveRule(name: RuleName, value: unknown): RuleSetting | undefined {
  const setting = ruleValueSchema.safeParse(value);
  if (!setting.success) {
    throw new SettingsError(`Rule "${name}" must be "off", "warn", "error", or [severity, options]`);
  }
  if (setting.data === "off") return undefined;
  if (typeof setting.data === "string") {
    return { severity: setting.data, options: {}, ignore: [] };
  }

  const [severity, fields] = setting.data;
  const schema = z.strictObject({
    ...ruleOptionFields[name],
    ignore: ruleRegistry[name].kind === "project" ? ignorePatterns : z.never().optional(),
  });
  const parsed = schema.safeParse(fields);
  if (!parsed.success) {
    throw new SettingsError(`Invalid options for rule "${name}": ${z.prettifyError(parsed.error)}`);
  }
  const { ignore, ...options } = parsed.data;
  return { severity, options, ignore: ignore ?? [] };
}

/** Validate the default export of a settings file and expand its presets. */
export function resolveSettings(config: unknown = {}): ResolvedSettings {
  const parsed = settingsSchema.safeParse(config);
  if (!parsed.success) throw new SettingsError(z.prettifyError(parsed.error));

  const { presets: selected = ["recommended"], rules: overrides = {} } = parsed.data;
  const rules: Partial<Record<RuleName, RuleSetting>> = {};
  for (const preset of selected) {
    for (const name of rulesForPreset(preset)) {
      rules[name] = { severity: ruleRegistry[name].severity, options: {}, ignore: [] };
    }
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (!Object.hasOwn(ruleRegistry, key)) throw new SettingsError(`Unknown rule "${key}"`);
    const name = key as RuleName;
    const rule = ruleRegistry[name];
    if (rule.since > release) {
      throw new SettingsError(`Rule "${name}" is unavailable in ${release} (planned for ${rule.since})`);
    }
    const setting = resolveRule(name, value);
    if (setting) rules[name] = setting;
    else delete rules[name];
  }
  return { presets: selected, rules };
}
