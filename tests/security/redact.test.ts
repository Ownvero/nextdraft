import { describe, expect, it, vi } from "vitest";
import { isMasked, redactSettings, redactVideoJob, sanitizeSettingsPatch, scrubSecretsFromText } from "@/lib/redact";
import type { SettingsConfig, VideoJob } from "@/lib/types";

const SECRET = "FAKE-TEST-VALUE-not-a-real-credential-SECRET";

function settings(): SettingsConfig {
  return {
    profile: { creatorName: "A", studioName: "Nextdraft", initials: "ND" },
    apiKeys: { openrouter: SECRET, grok: SECRET, anthropic: SECRET, openai: SECRET, gemini: SECRET },
    ollamaBaseUrl: "",
    dailyBudgetUsd: 1,
    promptCachingEnabled: true,
    roleModels: {} as SettingsConfig["roleModels"],
    proactive: {
      enabled: false, gmailAddress: "a@example.com", gmailAppPassword: SECRET,
      pollIntervalMin: 5, macNotifications: false, telegramBotToken: SECRET, telegramChatId: "1",
    },
    plugins: {
      youtube: { connected: true, handle: "h", channelUrl: "", apiKey: SECRET },
      instagram: { connected: true, handle: "h", accessToken: SECRET, accountId: "1" },
      tiktok: {
        connected: true, handle: "h", clientKey: "ck", clientSecret: SECRET,
        accessToken: SECRET, refreshToken: SECRET, codeVerifier: SECRET, oauthState: SECRET,
      },
      twitter: { connected: true, handle: "h", bearerToken: SECRET },
    },
  };
}

describe("credential redaction", () => {
  it("never includes a raw secret in redacted settings", () => {
    const out = JSON.stringify(redactSettings(settings()));
    expect(out).not.toContain(SECRET);
    expect(out).not.toContain("codeVerifier");
    expect(out).not.toContain("oauthState");
  });

  it("keeps non-secret fields and marks set secrets", () => {
    const r = redactSettings(settings());
    expect(r.profile.studioName).toBe("Nextdraft");
    expect(isMasked(r.apiKeys.openai)).toBe(true);
    expect(r.apiKeys.openai.endsWith("CRET")).toBe(true);
  });

  it("does not mutate the stored settings", () => {
    const s = settings();
    redactSettings(s);
    expect(s.apiKeys.openai).toBe(SECRET);
  });

  it("drops masked values and server-only fields from incoming patches", () => {
    const masked = redactSettings(settings());
    const patch = sanitizeSettingsPatch(masked);
    expect(patch.apiKeys).not.toHaveProperty("openai");
    expect(patch.plugins.tiktok).not.toHaveProperty("accessToken");
    expect(patch.plugins.tiktok).not.toHaveProperty("refreshToken");
  });

  it("lets the user set a new key or clear one", () => {
    const patch = sanitizeSettingsPatch({ apiKeys: { openai: "new-key-123", gemini: "" } });
    expect(patch.apiKeys).toEqual({ openai: "new-key-123", gemini: "" });
  });

  it("refuses client-supplied OAuth tokens", () => {
    const patch = sanitizeSettingsPatch({ plugins: { tiktok: { accessToken: "attacker", oauthState: "x" } } });
    expect(patch.plugins.tiktok).toEqual({});
  });

  it("scrubs known secrets from free text", () => {
    expect(scrubSecretsFromText(`error token=${SECRET}`, settings())).toBe("error token=[redacted]");
  });

  it("scrubs environment credentials, including encoded values in provider errors", () => {
    const credential = "FAKE TEST+/KEY";
    vi.stubEnv("OPENAI_API_KEY", credential);
    try {
      const formValue = new URLSearchParams({ token: credential }).toString().slice("token=".length);
      const encoded = encodeURIComponent(credential);
      const message = `Request rejected for ${formValue}, credential=${encoded}.`;
      expect(scrubSecretsFromText(message)).toBe("Request rejected for [redacted], credential=[redacted].");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("keeps error JSON readable while scrubbing recognizable token fields", () => {
    const log = JSON.stringify({ error: "HTTP 401", access_token: SECRET });
    expect(JSON.parse(scrubSecretsFromText(log))).toEqual({ error: "HTTP 401", access_token: "[redacted]" });
    expect(scrubSecretsFromText(`GET /?nd_token=${SECRET} 200`)).toBe("GET /?nd_token=[redacted] 200");
  });

  it("omits resumable worker sessions and redacts legacy job diagnostics without changing stored data", () => {
    const workerSession = "FAKE-WORKER-SESSION";
    const job = {
      claudeSessionId: workerSession,
      status: "completed",
      logs: [{ time: "now", message: `Session ${workerSession}` }],
      summary: `Rendered (${SECRET})`,
    } as VideoJob;
    const safeJob = redactVideoJob(job, settings());
    expect(safeJob).not.toHaveProperty("claudeSessionId");
    expect(safeJob.logs[0].message).toBe("Session [redacted]");
    expect(safeJob.summary).toBe("Rendered ([redacted])");
    expect(job.claudeSessionId).toBe(workerSession);
  });
});
