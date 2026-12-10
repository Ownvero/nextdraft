import type { SettingsConfig } from "./types";

// Credentials never leave the server. The browser gets a mask that shows a
// secret is set (and its last 4 characters) and sends the mask back unchanged
// when the user did not edit it.

export const SECRET_MASK_PREFIX = "••••••••";

type Path = readonly string[];

// Secrets the user may type in the UI.
const USER_SECRETS: Path[] = [
  ["apiKeys", "openrouter"],
  ["apiKeys", "grok"],
  ["apiKeys", "anthropic"],
  ["apiKeys", "openai"],
  ["apiKeys", "gemini"],
  ["postizApiKey"],
  ["proactive", "gmailAppPassword"],
  ["proactive", "telegramBotToken"],
  ["plugins", "youtube", "apiKey"],
  ["plugins", "instagram", "accessToken"],
  ["plugins", "tiktok", "clientSecret"],
  ["plugins", "twitter", "bearerToken"],
];

// Set only by the server's OAuth flow; the client may never write these.
const SERVER_ONLY: Path[] = [
  ["plugins", "tiktok", "accessToken"],
  ["plugins", "tiktok", "refreshToken"],
  ["plugins", "tiktok", "codeVerifier"],
  ["plugins", "tiktok", "oauthState"],
  ["plugins", "tiktok", "expiresAt"],
  ["plugins", "tiktok", "openId"],
];

type Obj = Record<string, unknown>;

function getAt(obj: unknown, path: Path): unknown {
  let cur: unknown = obj;
  for (const k of path) {
    if (!cur || typeof cur !== "object") return undefined;
    cur = (cur as Obj)[k];
  }
  return cur;
}

function setAt(obj: Obj, path: Path, value: unknown): void {
  let cur: Obj = obj;
  for (const k of path.slice(0, -1)) {
    if (!cur[k] || typeof cur[k] !== "object") return;
    cur = cur[k] as Obj;
  }
  cur[path[path.length - 1]] = value;
}

function deleteAt(obj: unknown, path: Path): void {
  let cur: unknown = obj;
  for (const k of path.slice(0, -1)) {
    if (!cur || typeof cur !== "object") return;
    cur = (cur as Obj)[k];
  }
  if (cur && typeof cur === "object") delete (cur as Obj)[path[path.length - 1]];
}

export function maskSecret(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) return "";
  return `${SECRET_MASK_PREFIX}${value.length > 12 ? value.slice(-4) : ""}`;
}

export function isMasked(value: unknown): boolean {
  return typeof value === "string" && value.startsWith(SECRET_MASK_PREFIX);
}

/** A deep copy of settings that is safe to send to the browser. */
export function redactSettings(settings: SettingsConfig): SettingsConfig {
  const copy = structuredClone(settings) as unknown as Obj;
  for (const p of [...USER_SECRETS, ["plugins", "tiktok", "accessToken"], ["plugins", "tiktok", "refreshToken"]] as Path[]) {
    const v = getAt(copy, p);
    if (typeof v === "string") setAt(copy, p, maskSecret(v));
  }
  for (const p of [["plugins", "tiktok", "codeVerifier"], ["plugins", "tiktok", "oauthState"]] as Path[]) {
    deleteAt(copy, p);
  }
  return copy as unknown as SettingsConfig;
}

/**
 * Clean an incoming settings patch: drop server-only fields, and drop masked
 * secrets so an unedited mask never overwrites the stored credential.
 * An empty string still clears a secret on purpose.
 */
export function sanitizeSettingsPatch<T>(patch: T): T {
  if (!patch || typeof patch !== "object") return patch;
  const copy = structuredClone(patch) as unknown as Obj;
  for (const p of SERVER_ONLY) deleteAt(copy, p);
  for (const p of USER_SECRETS) {
    const v = getAt(copy, p);
    if (v !== undefined && (typeof v !== "string" || isMasked(v))) deleteAt(copy, p);
  }
  return copy as unknown as T;
}

/** Mask any known secret value that appears inside free text (logs, errors). */
export function scrubSecretsFromText(text: string, settings: SettingsConfig): string {
  let out = text;
  for (const p of [...USER_SECRETS, ...SERVER_ONLY]) {
    const v = getAt(settings, p);
    if (typeof v === "string" && v.length >= 8) out = out.split(v).join(maskSecret(v));
  }
  return out;
}
