import { describe, expect, it } from "vitest";
import { isMasked, redactSettings, sanitizeSettingsPatch, scrubSecretsFromText } from "@/lib/redact";
import type { SettingsConfig } from "@/lib/types";

const SECRET = "FAKE-TEST-VALUE-not-a-real-credential-SECRET";

function settings(): SettingsConfig {
  return {
    profile: { creatorName: "A", studioName: "Nextdraft", initials: "ND" },
    apiKeys: { openrouter: SECRET, grok: SECRET, anthropic: SECRET, openai: SECRET, gemini: SECRET },
    ollamaBaseUrl: "",
    dailyBudgetUsd: 1,
    promptCachingEnabled: true,
    roleModels: {} as SettingsConfig["roleModels"],
    postizApiUrl: "https://api.postiz.com",
    postizApiKey: SECRET,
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
    expect(r.postizApiUrl).toBe("https://api.postiz.com");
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
    expect(scrubSecretsFromText(`error token=${SECRET}`, settings())).not.toContain(SECRET);
  });
});
