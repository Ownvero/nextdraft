import fs from "node:fs";
import { sessionTokenPath } from "./session";
import type { SettingsConfig, VideoJob } from "./types";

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

const DIAGNOSTIC_SECRETS: Path[] = [
  ...USER_SECRETS,
  ["plugins", "tiktok", "accessToken"],
  ["plugins", "tiktok", "refreshToken"],
  ["plugins", "tiktok", "codeVerifier"],
  ["plugins", "tiktok", "oauthState"],
];

const PROVIDER_ENV_KEYS = [
  "OPENROUTER_API_KEY", "XAI_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY",
  "CLAUDE_CODE_OAUTH_TOKEN", "CODEX_API_KEY",
];

const REDACTED = "[redacted]";
const CREDENTIAL_FIELD = /\b((?:api[-_]?key|access[-_]?token|refresh[-_]?token|session[-_]?(?:id|token)|client[-_]?secret|code[-_]?verifier|oauth[-_]?state|gmailAppPassword|telegramBotToken|bearerToken|nd_token|nd_session|x-nextdraft-token)["']?\s*[:=]\s*)("(?:\\.|[^"\\])*"|'[^'\r\n]*'|[^\s&#,;"'<>}]+)/gi;
const AUTHORIZATION = /\b((?:authorization["']?\s*[:=]\s*["']?)?(?:Bearer|Basic)\s+)[a-z0-9._~+/%=-]{16,}/gi;
const SENSITIVE_QUERY = /([?&](?:key|code|state)=)[^\s&#"'<>]+/gi;
const TOKEN_FORMAT = /\b(?:sk-[a-z0-9_-]{16,}|eyJ[a-z0-9_-]{8,}\.[a-z0-9_-]{8,}\.[a-z0-9_-]{8,})/gi;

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
  const lastError = settings.proactive.lastError;
  if (typeof lastError === "string") setAt(copy, ["proactive", "lastError"], scrubSecretsFromText(lastError, settings));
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

function readSessionToken(): string | undefined {
  try {
    const token = fs.readFileSync(sessionTokenPath(), "utf8").trim();
    if (/^[a-f0-9]{64}$/.test(token)) return token;
  } catch {
    // Diagnostics must not create a session token or fail if it is unavailable.
  }
}

export function createSecretScrubber(
  settings?: SettingsConfig,
  extraSecrets: readonly (string | null | undefined)[] = []
): (text: string) => string {
  const values = [
    ...DIAGNOSTIC_SECRETS.map((p) => getAt(settings, p)),
    ...PROVIDER_ENV_KEYS.map((key) => process.env[key]),
    readSessionToken(),
    ...extraSecrets,
  ];
  const variants = new Set<string>();
  for (const value of values) {
    if (typeof value !== "string" || value.trim().length < 4) continue;
    for (const secret of [value, value.trim()]) {
      variants.add(secret);
      variants.add(JSON.stringify(secret).slice(1, -1));
      // Provider errors can contain a JSON body, a URL or form-encoded values.
      const encoded = new URLSearchParams({ value: secret }).toString().slice("value=".length);
      variants.add(encoded);
      try {
        variants.add(encodeURIComponent(secret));
      } catch {
        // A malformed Unicode character still has raw and JSON variants.
      }
    }
  }
  const knownSecrets = [...variants].sort((a, b) => b.length - a.length);
  return (text: string) => {
    let out = text;
    for (const secret of knownSecrets) out = out.replaceAll(secret, REDACTED);
    return out
      .replace(AUTHORIZATION, `$1${REDACTED}`)
      .replace(CREDENTIAL_FIELD, (_match, prefix: string, value: string) => {
        const quote = value[0] === '"' || value[0] === "'" ? value[0] : "";
        return `${prefix}${quote}${REDACTED}${quote}`;
      })
      .replace(SENSITIVE_QUERY, `$1${REDACTED}`)
      .replace(TOKEN_FORMAT, REDACTED);
  };
}

/** Remove credential values entirely from diagnostics, errors, and agent text. */
export function scrubSecretsFromText(
  text: string,
  settings?: SettingsConfig,
  extraSecrets?: readonly (string | null | undefined)[]
): string {
  return createSecretScrubber(settings, extraSecrets)(text);
}

/** The worker's resumable session identifier is server-only. */
export function redactVideoJob(job: VideoJob, settings: SettingsConfig): VideoJob {
  const { claudeSessionId, ...publicJob } = job;
  const scrub = createSecretScrubber(settings, [claudeSessionId]);
  return {
    ...publicJob,
    logs: (job.logs || []).map((log) => ({ ...log, message: scrub(log.message) })),
    summary: job.summary === undefined ? undefined : scrub(job.summary),
    error: job.error === undefined ? undefined : scrub(job.error),
  };
}
