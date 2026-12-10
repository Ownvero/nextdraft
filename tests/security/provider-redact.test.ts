import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sandbox } from "../helpers";

const FAKE_KEY = "FAKE TEST PROVIDER KEY";
const FAKE_GMAIL_PASSWORD = "FAKE-GMAIL-PASSWORD";
const FAKE_TELEGRAM_TOKEN = "FAKE-TELEGRAM-TOKEN";
const FAKE_SESSION_TOKEN = "f".repeat(64);
const originalRoot = process.cwd();

let root: string;
let callLlm: typeof import("@/lib/llm").callLlm;
let getProactive: typeof import("@/app/api/proactive/route").GET;

beforeAll(async () => {
  ({ root } = sandbox());
  fs.writeFileSync(path.join(root, "data", ".session-token"), FAKE_SESSION_TOKEN, { mode: 0o600 });
  const store = await import("@/lib/store");
  const db = store.readDb();
  db.settings.roleModels.chief = { provider: "openai", model: "gpt-4o" };
  db.settings.roleModels.editor = { provider: "gemini", model: "gemini-2.5-flash" };
  db.settings.proactive.gmailAppPassword = FAKE_GMAIL_PASSWORD;
  db.settings.proactive.telegramBotToken = FAKE_TELEGRAM_TOKEN;
  db.settings.proactive.lastError = `Gmail authentication failed for ${FAKE_GMAIL_PASSWORD} (session ${FAKE_SESSION_TOKEN})`;
  store.writeDb(db);

  ({ callLlm } = await import("@/lib/llm"));
  ({ GET: getProactive } = await import("@/app/api/proactive/route"));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

afterAll(() => {
  process.chdir(originalRoot);
  fs.rmSync(path.dirname(root), { recursive: true, force: true });
});

describe("provider and API credential redaction", () => {
  it("reports a provider error without including the submitted credential", async () => {
    vi.stubEnv("OPENAI_API_KEY", FAKE_KEY);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(`Invalid credential ${FAKE_KEY}`, { status: 401 })));
    await expect(callLlm({ agent: "chief", systemPrompt: "Test", userPrompt: "Hello" }))
      .rejects.toThrow("openai API error (401): Invalid credential [redacted]");
  });

  it("sends the Gemini credential in a header and scrubs model output", async () => {
    vi.stubEnv("GEMINI_API_KEY", FAKE_KEY);
    const request = vi.fn().mockResolvedValue(Response.json({
      candidates: [{ content: { parts: [{ text: `Editing preview with diagnostic ${FAKE_KEY}` }] } }],
    }));
    vi.stubGlobal("fetch", request);
    const result = await callLlm({ agent: "editor", systemPrompt: "Test", userPrompt: "Hello" });

    expect(request).toHaveBeenCalledWith(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
      expect.objectContaining({ headers: expect.objectContaining({ "x-goog-api-key": FAKE_KEY }) })
    );
    expect(result.text).toBe("Editing preview with diagnostic [redacted]");
  });

  it("returns credential masks and scrubbed diagnostics from proactive settings", async () => {
    const response = await getProactive();
    const { proactive } = await response.json();
    expect(response.status).toBe(200);
    expect(proactive.gmailAppPassword).toMatch(/^••••••••/);
    expect(proactive.telegramBotToken).toMatch(/^••••••••/);
    expect(proactive.lastError).toBe("Gmail authentication failed for [redacted] (session [redacted])");
    expect(JSON.stringify(proactive)).not.toContain(FAKE_GMAIL_PASSWORD);
    expect(JSON.stringify(proactive)).not.toContain(FAKE_TELEGRAM_TOKEN);
    expect(JSON.stringify(proactive)).not.toContain(FAKE_SESSION_TOKEN);
  });
});
