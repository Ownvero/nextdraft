"use client";

import React, { useState } from "react";
import { ArrowLeft, ArrowRight, Check, Copy, RefreshCw, X } from "lucide-react";
import { Badge, Button } from "@astryxdesign/core";
import { BrandMark } from "./BrandLogo";
import {
  GmailLogo,
  InstagramLogo,
  TikTokLogo,
  XLogo,
  YouTubeLogo,
} from "./SocialIcons";
import type { SettingsConfig } from "@/lib/types";

interface CliStatus {
  claude: boolean;
  codex: boolean;
  antigravity?: boolean;
  ffmpeg?: boolean;
  ytDlp?: boolean;
  whisper?: boolean;
  python3?: boolean;
  platform?: string;
}

// Windows PowerShell 5 has no "&&"; ";" runs the login step after the install.
function installCommands(platform?: string) {
  const then = platform === "win32" ? ";" : " &&";
  return {
    claude: `npm install -g @anthropic-ai/claude-code${then} claude login`,
    codex: `npm install -g @openai/codex${then} codex login`,
    antigravity:
      platform === "win32"
        ? "See Google Antigravity's CLI install page for Windows, then run: agy"
        : "curl -fsSL https://antigravity.google/cli/install.sh | bash && agy",
  };
}

interface OnboardingWizardProps {
  settings: SettingsConfig;
  cliStatus: CliStatus | null;
  onRecheckCli: () => void;
  onComplete: (nextSettings: SettingsConfig) => Promise<void>;
  onSkip: () => Promise<void>;
  onToast: (msg: string) => void;
}

type EngineChoice = "mixed" | "claude" | "codex" | "antigravity" | "api";

const CHATGPT_HELPER_PROMPT = `Based on everything you know about me, summarize my creator profile in 5 short plain-text sections (no markdown formatting):
1. About me & my 3 main content pillars
2. My voice, humour, and favorite creator inspirations
3. My target audience
4. My visual & editing taste (what I like and what I avoid)
5. My brand deal categories, rough rates, and private boundaries`;

export default function OnboardingWizard({
  settings,
  cliStatus,
  onRecheckCli,
  onComplete,
  onSkip,
  onToast,
}: OnboardingWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [saving, setSaving] = useState(false);

  // Step 1: Studio Profile & AI Engine
  const [creatorName, setCreatorName] = useState(
    settings.profile?.creatorName === "Creator"
      ? ""
      : settings.profile?.creatorName || ""
  );
  const [studioName, setStudioName] = useState(
    settings.profile?.studioName || "Creator Studio"
  );
  const [initials, setInitials] = useState(settings.profile?.initials || "CS");
  const [engine, setEngine] = useState<EngineChoice>(() => {
    if (cliStatus?.claude && !cliStatus?.codex) return "claude";
    if (cliStatus?.codex && !cliStatus?.claude) return "codex";
    if (cliStatus?.claude && cliStatus?.codex) return "mixed";
    return "mixed";
  });
  const [apiKeys, setApiKeys] = useState({ ...settings.apiKeys });

  // Step 2: Plain-English Brand Brain
  const [aboutAndPillars, setAboutAndPillars] = useState("");
  const [voiceAndStyle, setVoiceAndStyle] = useState("");
  const [audience, setAudience] = useState("");
  const [visualTaste, setVisualTaste] = useState("");
  const [sponsorshipsAndBoundaries, setSponsorshipsAndBoundaries] =
    useState("");
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  // Step 3: Channels
  const [ytHandle, setYtHandle] = useState(settings.plugins.youtube.handle || "");
  const [igHandle, setIgHandle] = useState(settings.plugins.instagram.handle || "");
  const [ttHandle, setTtHandle] = useState(settings.plugins.tiktok.handle || "");
  const [twHandle, setTwHandle] = useState(settings.plugins.twitter?.handle || "");
  const [gmailAddress, setGmailAddress] = useState(
    settings.proactive.gmailAddress || ""
  );

  const buildRoleModels = (): SettingsConfig["roleModels"] => {
    if (engine === "claude") {
      return {
        chief: { provider: "claude-cli", model: "sonnet" },
        researcher: { provider: "claude-cli", model: "haiku" },
        scriptwriter: { provider: "claude-cli", model: "sonnet" },
        outreach: { provider: "claude-cli", model: "sonnet" },
        editor: { provider: "claude-cli", model: "opus" },
      };
    }
    if (engine === "codex") {
      return {
        chief: { provider: "codex-cli", model: "default" },
        researcher: { provider: "codex-cli", model: "default" },
        scriptwriter: { provider: "codex-cli", model: "default" },
        outreach: { provider: "codex-cli", model: "default" },
        editor: { provider: "codex-cli", model: "default" },
      };
    }
    if (engine === "antigravity") {
      return {
        chief: { provider: "antigravity-cli", model: "default" },
        researcher: { provider: "antigravity-cli", model: "default" },
        scriptwriter: { provider: "antigravity-cli", model: "default" },
        outreach: { provider: "antigravity-cli", model: "default" },
        editor: { provider: "antigravity-cli", model: "default" },
      };
    }
    if (engine === "api") {
      if (apiKeys.openrouter.trim()) {
        return {
          chief: { provider: "openrouter", model: "anthropic/claude-sonnet-4" },
          researcher: { provider: "openrouter", model: "google/gemini-2.5-flash" },
          scriptwriter: { provider: "openrouter", model: "anthropic/claude-sonnet-4" },
          outreach: { provider: "openrouter", model: "google/gemini-2.5-flash" },
          editor: { provider: "openrouter", model: "anthropic/claude-sonnet-4" },
        };
      }
      if (apiKeys.grok?.trim()) {
        return {
          chief: { provider: "grok", model: "grok-3" },
          researcher: { provider: "grok", model: "grok-3-mini" },
          scriptwriter: { provider: "grok", model: "grok-3" },
          outreach: { provider: "grok", model: "grok-3-mini" },
          editor: { provider: "grok", model: "grok-3" },
        };
      }
      if (apiKeys.gemini.trim()) {
        return {
          chief: { provider: "gemini", model: "gemini-2.5-flash" },
          researcher: { provider: "gemini", model: "gemini-2.5-flash" },
          scriptwriter: { provider: "gemini", model: "gemini-2.5-pro" },
          outreach: { provider: "gemini", model: "gemini-2.5-flash" },
          editor: { provider: "gemini", model: "gemini-2.5-pro" },
        };
      }
      if (apiKeys.anthropic.trim()) {
        return {
          chief: { provider: "anthropic", model: "claude-sonnet-4-20250514" },
          researcher: { provider: "anthropic", model: "claude-3-5-haiku-latest" },
          scriptwriter: { provider: "anthropic", model: "claude-sonnet-4-20250514" },
          outreach: { provider: "anthropic", model: "claude-sonnet-4-20250514" },
          editor: { provider: "anthropic", model: "claude-sonnet-4-20250514" },
        };
      }
      if (apiKeys.openai.trim()) {
        return {
          chief: { provider: "openai", model: "gpt-4o-mini" },
          researcher: { provider: "openai", model: "gpt-4o-mini" },
          scriptwriter: { provider: "openai", model: "gpt-4o" },
          outreach: { provider: "openai", model: "gpt-4o-mini" },
          editor: { provider: "openai", model: "gpt-4o" },
        };
      }
      if (apiKeys.openrouter.trim()) {
        return {
          chief: { provider: "openrouter", model: "google/gemini-2.5-flash" },
          researcher: { provider: "openrouter", model: "google/gemini-2.5-flash" },
          scriptwriter: { provider: "openrouter", model: "anthropic/claude-sonnet-4" },
          outreach: { provider: "openrouter", model: "anthropic/claude-sonnet-4" },
          editor: { provider: "openrouter", model: "anthropic/claude-sonnet-4" },
        };
      }
    }
    return {
      chief: { provider: "codex-cli", model: "default" },
      researcher: { provider: "codex-cli", model: "default" },
      scriptwriter: { provider: "claude-cli", model: "sonnet" },
      outreach: { provider: "claude-cli", model: "sonnet" },
      editor: { provider: "claude-cli", model: "opus" },
    };
  };

  const handleFinish = async () => {
    setSaving(true);
    try {
      const hasBrainInput = Boolean(
        aboutAndPillars.trim() ||
          voiceAndStyle.trim() ||
          audience.trim() ||
          visualTaste.trim() ||
          sponsorshipsAndBoundaries.trim()
      );

      if (hasBrainInput) {
        await fetch("/api/brain/setup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            creatorName: creatorName.trim() || "Creator",
            aboutAndPillars,
            voiceAndStyle,
            audience,
            visualTaste,
            sponsorshipsAndBoundaries,
          }),
        });
      }

      const cleanYt = ytHandle.trim();
      const cleanIg = igHandle.trim();
      const cleanTt = ttHandle.trim();
      const cleanTw = twHandle.trim();

      const nextSettings: SettingsConfig = {
        ...settings,
        onboardingCompleted: true,
        profile: {
          creatorName: creatorName.trim() || settings.profile?.creatorName || "Creator",
          studioName: studioName.trim() || settings.profile?.studioName || "Creator Studio",
          initials:
            initials.trim().toUpperCase().slice(0, 3) ||
            settings.profile?.initials ||
            "CS",
        },
        apiKeys,
        roleModels: buildRoleModels(),
        proactive: {
          ...settings.proactive,
          gmailAddress: gmailAddress.trim() || settings.proactive.gmailAddress,
        },
        plugins: {
          youtube: {
            ...settings.plugins.youtube,
            handle: cleanYt || settings.plugins.youtube.handle,
            connected: Boolean(
              cleanYt ||
                settings.plugins.youtube.handle ||
                settings.plugins.youtube.channelUrl
            ),
          },
          instagram: {
            ...settings.plugins.instagram,
            handle: cleanIg || settings.plugins.instagram.handle,
            connected: Boolean(cleanIg || settings.plugins.instagram.handle),
          },
          tiktok: {
            ...settings.plugins.tiktok,
            handle: cleanTt || settings.plugins.tiktok.handle,
            connected: Boolean(
              cleanTt ||
                settings.plugins.tiktok.accessToken ||
                settings.plugins.tiktok.handle
            ),
          },
          twitter: {
            ...(settings.plugins.twitter || {
              connected: false,
              handle: "",
              bearerToken: "",
            }),
            handle: cleanTw || settings.plugins.twitter?.handle || "",
            connected: Boolean(cleanTw || settings.plugins.twitter?.handle),
          },
        },
      };

      await onComplete(nextSettings);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm">
      <div className="hud-panel flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl shadow-2xl">
        {/* Top Bar */}
        <div className="flex items-center justify-between border-b border-[var(--color-border)] px-6 py-4">
          <div className="flex items-center gap-3">
            <BrandMark className="h-8 w-8" />
            <div>
              <h1 className="text-sm font-semibold text-primary">
                Studio Setup Guide
              </h1>
              <div className="mt-0.5 flex items-center gap-2 text-[11px] text-secondary">
                <span className={step === 1 ? "font-semibold text-primary" : ""}>
                  1. Studio &amp; AI
                </span>
                <span>·</span>
                <span className={step === 2 ? "font-semibold text-primary" : ""}>
                  2. Your Brand
                </span>
                <span>·</span>
                <span className={step === 3 ? "font-semibold text-primary" : ""}>
                  3. Channels
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onSkip}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs text-secondary hover:bg-[var(--color-overlay-hover)] hover:text-primary"
          >
            <span>Skip</span>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-sm font-semibold text-primary">
                  Your Studio
                </h2>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs text-secondary">
                      Your Name
                    </label>
                    <input
                      value={creatorName}
                      onChange={(e) => setCreatorName(e.target.value)}
                      placeholder="e.g. Alex"
                      className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-secondary">
                      Studio Name
                    </label>
                    <input
                      value={studioName}
                      onChange={(e) => {
                        const val = e.target.value;
                        setStudioName(val);
                        const letters = val
                          .trim()
                          .split(/\s+/)
                          .map((w) => w[0])
                          .join("")
                          .toUpperCase()
                          .slice(0, 2);
                        if (letters) setInitials(letters);
                      }}
                      placeholder="e.g. Alex Studio"
                      className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-secondary">
                      Badge Initials
                    </label>
                    <input
                      maxLength={3}
                      value={initials}
                      onChange={(e) => setInitials(e.target.value.toUpperCase())}
                      placeholder="AS"
                      className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs uppercase text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                    />
                  </div>
                </div>
              </div>

              <div className="border-t border-[var(--color-border)] pt-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-primary">
                    AI Engine
                  </h2>
                  <button
                    type="button"
                    onClick={onRecheckCli}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-secondary hover:text-primary"
                  >
                    <RefreshCw className="h-3 w-3" /> Recheck CLIs
                  </button>
                </div>

                <div className="mt-2.5 flex flex-wrap gap-2">
                  <Badge
                    label={`Claude CLI: ${cliStatus?.claude ? "Ready" : "Not installed"}`}
                    variant={cliStatus?.claude ? "success" : "neutral"}
                  />
                  <Badge
                    label={`Codex CLI: ${cliStatus?.codex ? "Ready" : "Not installed"}`}
                    variant={cliStatus?.codex ? "success" : "neutral"}
                  />
                  <Badge
                    label={`Antigravity CLI: ${cliStatus?.antigravity ? "Ready" : "Not installed"}`}
                    variant={cliStatus?.antigravity ? "success" : "neutral"}
                  />
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {(
                    [
                      ["mixed", "Mixed CLI"],
                      ["claude", "Claude Pro"],
                      ["codex", "ChatGPT Plus"],
                      ["antigravity", "Antigravity"],
                      ["api", "API Keys"],
                    ] as [EngineChoice, string][]
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setEngine(id)}
                      className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                        engine === id
                          ? "hud-panel-active text-primary"
                          : "border-[var(--color-border)] bg-[var(--color-background-muted)] text-secondary hover:text-primary"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {(engine === "claude" || engine === "mixed") &&
                  !cliStatus?.claude && (
                    <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-[11px]">
                      <code className="truncate font-mono text-primary">
                        {installCommands(cliStatus?.platform).claude}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(
                            installCommands(cliStatus?.platform).claude
                          );
                          onToast("Copied Claude install command");
                        }}
                        className="shrink-0 rounded border border-[var(--color-border)] bg-[var(--color-background-surface)] px-2 py-0.5 text-[10px] font-medium text-primary"
                      >
                        Copy
                      </button>
                    </div>
                  )}

                {(engine === "codex" || engine === "mixed") &&
                  !cliStatus?.codex && (
                    <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-[11px]">
                      <code className="truncate font-mono text-primary">
                        {installCommands(cliStatus?.platform).codex}
                      </code>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(
                            installCommands(cliStatus?.platform).codex
                          );
                          onToast("Copied Codex install command");
                        }}
                        className="shrink-0 rounded border border-[var(--color-border)] bg-[var(--color-background-surface)] px-2 py-0.5 text-[10px] font-medium text-primary"
                      >
                        Copy
                      </button>
                    </div>
                  )}

                {engine === "antigravity" && !cliStatus?.antigravity && (
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-[11px]">
                    <code className="truncate font-mono text-primary">
                      {installCommands(cliStatus?.platform).antigravity}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(
                          installCommands(cliStatus?.platform).antigravity
                        );
                        onToast("Copied Antigravity install command");
                      }}
                      className="shrink-0 rounded border border-[var(--color-border)] bg-[var(--color-background-surface)] px-2 py-0.5 text-[10px] font-medium text-primary"
                    >
                      Copy
                    </button>
                  </div>
                )}

                {engine === "api" && (
                  <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {(
                      [
                        ["openrouter", "OpenRouter API Key (All Models)", "sk-or-..."],
                        ["grok", "Grok (xAI) API Key", "xai-..."],
                        ["gemini", "Google Gemini API Key", "AIza..."],
                        ["anthropic", "Anthropic API Key", "sk-ant-..."],
                        ["openai", "OpenAI API Key", "sk-..."],
                      ] as const
                    ).map(([key, label, ph]) => (
                      <div key={key}>
                        <label className="mb-1 block text-[11px] text-secondary">
                          {label}
                        </label>
                        <input
                          type="password"
                          value={apiKeys[key] || ""}
                          onChange={(e) =>
                            setApiKeys({ ...apiKeys, [key]: e.target.value })
                          }
                          placeholder={ph}
                          className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-1.5 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-primary">
                  Tell Your Agents About You
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(CHATGPT_HELPER_PROMPT);
                    setCopiedPrompt(true);
                    onToast("Copied prompt for ChatGPT / Claude");
                    setTimeout(() => setCopiedPrompt(false), 1800);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2.5 py-1 text-[11px] font-medium text-primary hover:border-[var(--color-border-emphasized)]"
                >
                  {copiedPrompt ? (
                    <Check className="h-3 w-3 text-[var(--color-text-success)]" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  Copy ChatGPT helper prompt
                </button>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-primary">
                  Who are you &amp; what content do you make?
                </label>
                <textarea
                  rows={3}
                  value={aboutAndPillars}
                  onChange={(e) => setAboutAndPillars(e.target.value)}
                  placeholder="Example: Filmmaker & tech creator. 50% behind-the-scenes projects, 25% travel & experiences, 25% comedy sketches."
                  className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3 text-xs leading-relaxed text-primary outline-none placeholder:text-secondary focus:border-[var(--color-border-emphasized)]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-primary">
                  Your voice &amp; favorite creators
                </label>
                <textarea
                  rows={2}
                  value={voiceAndStyle}
                  onChange={(e) => setVoiceAndStyle(e.target.value)}
                  placeholder="Example: Relaxed, conversational, dry humour. Prefer bullet talking points over word-for-word scripts."
                  className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3 text-xs leading-relaxed text-primary outline-none placeholder:text-secondary focus:border-[var(--color-border-emphasized)]"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-primary">
                    Target audience
                  </label>
                  <textarea
                    rows={3}
                    value={audience}
                    onChange={(e) => setAudience(e.target.value)}
                    placeholder="Example: Curious young adults, creators, and entrepreneurs who enjoy personality-led storytelling."
                    className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3 text-xs leading-relaxed text-primary outline-none placeholder:text-secondary focus:border-[var(--color-border-emphasized)]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-primary">
                    Visual &amp; editing taste
                  </label>
                  <textarea
                    rows={3}
                    value={visualTaste}
                    onChange={(e) => setVisualTaste(e.target.value)}
                    placeholder="Example: Clean, cinematic, purposeful cuts. Avoid cluttered screens, zoom spam, and loud yellow captions."
                    className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3 text-xs leading-relaxed text-primary outline-none placeholder:text-secondary focus:border-[var(--color-border-emphasized)]"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-primary">
                  Brand deals, rates &amp; boundaries (optional)
                </label>
                <textarea
                  rows={2}
                  value={sponsorshipsAndBoundaries}
                  onChange={(e) => setSponsorshipsAndBoundaries(e.target.value)}
                  placeholder="Example: Open to cameras, editing tools, tech & travel brands. Starting rate $1,500. Keep family private."
                  className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3 text-xs leading-relaxed text-primary outline-none placeholder:text-secondary focus:border-[var(--color-border-emphasized)]"
                />
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <h2 className="text-sm font-semibold text-primary">
                Your Channels (Optional)
              </h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3.5">
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-primary">
                    <YouTubeLogo size={20} /> YouTube
                  </div>
                  <input
                    value={ytHandle}
                    onChange={(e) => setYtHandle(e.target.value)}
                    placeholder="@yourhandle"
                    className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-surface)] px-3 py-1.5 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                  />
                </div>

                <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3.5">
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-primary">
                    <InstagramLogo size={20} /> Instagram
                  </div>
                  <input
                    value={igHandle}
                    onChange={(e) => setIgHandle(e.target.value)}
                    placeholder="@yourhandle"
                    className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-surface)] px-3 py-1.5 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                  />
                </div>

                <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3.5">
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-primary">
                    <TikTokLogo size={20} /> TikTok
                  </div>
                  <input
                    value={ttHandle}
                    onChange={(e) => setTtHandle(e.target.value)}
                    placeholder="@yourhandle"
                    className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-surface)] px-3 py-1.5 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                  />
                </div>

                <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3.5">
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-primary">
                    <XLogo size={20} /> X (Twitter)
                  </div>
                  <input
                    value={twHandle}
                    onChange={(e) => setTwHandle(e.target.value)}
                    placeholder="@yourhandle"
                    className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-surface)] px-3 py-1.5 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                  />
                </div>

                <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3.5">
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-primary">
                    <GmailLogo size={20} /> Gmail
                  </div>
                  <input
                    value={gmailAddress}
                    onChange={(e) => setGmailAddress(e.target.value)}
                    placeholder="you@gmail.com"
                    className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-surface)] px-3 py-1.5 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                  />
                </div>
              </div>
              <p className="text-xs text-secondary">
                YouTube subscribers sync immediately from your handle. Add API
                tokens or a Gmail App Password anytime in Plugins.
              </p>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-[var(--color-border)] px-6 py-3.5">
          <div>
            {step > 1 && (
              <Button
                label="Back"
                variant="secondary"
                size="sm"
                icon={<ArrowLeft className="h-3.5 w-3.5" />}
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
              />
            )}
          </div>
          <div className="flex items-center gap-2">
            {step < 3 ? (
              <Button
                label="Next"
                variant="primary"
                size="sm"
                endContent={<ArrowRight className="h-3.5 w-3.5" />}
                onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
              />
            ) : (
              <Button
                label={saving ? "Saving..." : "Finish Setup"}
                variant="primary"
                size="sm"
                icon={<Check className="h-3.5 w-3.5" />}
                onClick={handleFinish}
                isDisabled={saving}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
