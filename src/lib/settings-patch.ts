import type { SettingsConfig } from "./types";

// The browser edits a copy of the settings, and other screens, windows or the
// server (OAuth, inbox checks) can change them meanwhile. Saving that whole
// copy would undo their changes, e.g. disconnect a plugin, so forms send only
// the fields the user changed.

type Obj = Record<string, unknown>;

const isObject = (value: unknown): value is Obj =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// Sections the settings API merges field by field. Anything else it replaces
// as a whole, so a change there must be sent as a whole.
const MERGED_SECTIONS = ["apiKeys", "roleModels", "proactive"] as const;

function changedFields(base: unknown, next: unknown): Obj {
  const before = isObject(base) ? base : {};
  return Object.fromEntries(
    Object.entries(isObject(next) ? next : {}).filter(([key, value]) => !same(before[key], value))
  );
}

/** Only what changed between `base` and `next`, in the shape PUT /api/settings merges. */
export function settingsPatch(base: SettingsConfig, next: SettingsConfig): Partial<SettingsConfig> {
  const patch = changedFields(base, next);
  for (const section of MERGED_SECTIONS) {
    if (section in patch) patch[section] = changedFields(base[section], next[section]);
  }
  if ("plugins" in patch) {
    const before = base.plugins as unknown as Obj;
    const plugins = changedFields(before, next.plugins);
    for (const name of Object.keys(plugins)) {
      plugins[name] = changedFields(before[name], plugins[name]);
    }
    patch.plugins = plugins;
  }
  return patch as Partial<SettingsConfig>;
}

/** Move unsaved edits (base -> draft) onto newer settings from the server. */
export function rebaseSettings(
  base: SettingsConfig,
  draft: SettingsConfig,
  latest: SettingsConfig
): SettingsConfig {
  const patch = settingsPatch(base, draft) as unknown as Obj;
  const merged: Obj = { ...(latest as unknown as Obj), ...patch };
  for (const section of MERGED_SECTIONS) {
    if (section in patch) merged[section] = { ...latest[section], ...(patch[section] as Obj) };
  }
  if ("plugins" in patch) {
    const plugins: Obj = { ...latest.plugins };
    for (const [name, fields] of Object.entries(patch.plugins as Obj)) {
      plugins[name] = { ...(plugins[name] as Obj | undefined), ...(fields as Obj) };
    }
    merged.plugins = plugins;
  }
  return merged as unknown as SettingsConfig;
}
