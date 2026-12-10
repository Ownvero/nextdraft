"use client";

import React, { useState } from "react";
import {
  Bell,
  CheckCircle2,
  Plug,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { Badge, Button, Switch } from "@astryxdesign/core";
import {
  GmailLogo,
  InstagramLogo,
  TelegramLogo,
  TikTokLogo,
  XLogo,
  YouTubeLogo,
} from "./SocialIcons";
import type { SettingsConfig } from "@/lib/types";

interface PluginsTabProps {
  settings: SettingsConfig;
  onSave: (next: SettingsConfig) => Promise<void>;
  onCheckGmail: () => Promise<void>;
  onSimulateAlert: () => Promise<void>;
  checkingInbox: boolean;
  simulatingAlert: boolean;
}

type PluginKey =
  | "gmail"
  | "instagram"
  | "youtube"
  | "tiktok"
  | "twitter"
  | "telegram"
  | "postiz";

export default function PluginsTab({
  settings,
  onSave,
  onCheckGmail,
  onSimulateAlert,
  checkingInbox,
  simulatingAlert,
}: PluginsTabProps) {
  const [draft, setDraft] = useState<SettingsConfig>(settings);
  const [expanded, setExpanded] = useState<PluginKey>("gmail");
  const [saving, setSaving] = useState(false);
  const [igSyncing, setIgSyncing] = useState(false);
  const [igLive, setIgLive] = useState<{
    connected: boolean;
    error?: string;
    profile?: {
      username: string;
      name?: string;
      followersCount?: number;
      followsCount?: number;
      mediaCount?: number;
      accountType?: string;
    };
    media: {
      id: string;
      caption?: string;
      mediaType?: string;
      permalink?: string;
      likeCount?: number;
      commentsCount?: number;
      timestamp?: string;
    }[];
  } | null>(null);

  const [ttSyncing, setTtSyncing] = useState(false);
  const [ttConnecting, setTtConnecting] = useState(false);
  const [twSyncing, setTwSyncing] = useState(false);
  const [twLive, setTwLive] = useState<{
    connected: boolean;
    handle: string;
    error?: string;
    profile?: {
      username: string;
      name?: string;
      followersCount?: number;
      tweetCount?: number;
    };
    tweets: {
      id: string;
      text: string;
      likeCount?: number;
      replyCount?: number;
      permalink: string;
    }[];
  } | null>(null);
  const [ttLive, setTtLive] = useState<{
    connected: boolean;
    error?: string;
    profile?: {
      displayName: string;
      followerCount?: number;
      followingCount?: number;
      likesCount?: number;
      videoCount?: number;
    };
    videos: {
      id: string;
      title?: string;
      description?: string;
      shareUrl?: string;
      viewCount?: number;
      likeCount?: number;
      commentCount?: number;
    }[];
  } | null>(null);

  const handleSyncInstagram = async () => {
    setIgSyncing(true);
    try {
      const res = await fetch("/api/plugins/instagram", { cache: "no-store" });
      const json = await res.json();
      setIgLive(json);
    } finally {
      setIgSyncing(false);
    }
  };

  const handleSyncTikTok = async () => {
    setTtSyncing(true);
    try {
      const res = await fetch("/api/plugins/tiktok", { cache: "no-store" });
      const json = await res.json();
      setTtLive(json);
    } finally {
      setTtSyncing(false);
    }
  };

  const handleSyncTwitter = async () => {
    setTwSyncing(true);
    try {
      const res = await fetch("/api/plugins/twitter", { cache: "no-store" });
      const json = await res.json();
      setTwLive(json);
    } finally {
      setTwSyncing(false);
    }
  };

  const handleConnectTikTok = async () => {
    setTtConnecting(true);
    try {
      await saveDraft(draft);
      const res = await fetch("/api/plugins/tiktok", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "auth_url" }),
      });
      const json = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !json.url) {
        setTtLive({
          connected: false,
          videos: [],
          error: json.error || "Could not start TikTok OAuth login.",
        });
        return;
      }
      // Open TikTok OAuth in the system browser (avoids trapping Nextdraft's WKWebView on TikTok's For You page)
      window.open(json.url, "_blank", "noopener,noreferrer");
      setTtLive({
        connected: false,
        videos: [],
        error:
          "Opened TikTok authorization in your browser. Click Authorize there, then click 'Test & Sync Live Profile' here.",
      });
    } finally {
      setTtConnecting(false);
    }
  };

  const saveDraft = async (next: SettingsConfig) => {
    setDraft(next);
    setSaving(true);
    try {
      await onSave(next);
    } finally {
      setSaving(false);
    }
  };

  const gmailConnected = Boolean(
    draft.proactive.gmailAddress && draft.proactive.gmailAppPassword
  );
  const igConnected = Boolean(draft.plugins.instagram.handle);
  const ytConnected = Boolean(draft.plugins.youtube.handle || draft.plugins.youtube.channelUrl);
  const ttConnected = Boolean(
    draft.plugins.tiktok.accessToken || draft.plugins.tiktok.handle
  );
  const twConnected = Boolean(draft.plugins.twitter?.handle);
  const tgConnected = Boolean(
    draft.proactive.telegramBotToken && draft.proactive.telegramChatId
  );
  const postizConnected = Boolean(draft.postizApiUrl && draft.postizApiKey);

  const cards: {
    id: PluginKey;
    name: string;
    connected: boolean;
    badge: string;
    icon: React.ReactNode;
    accent: string;
  }[] = [
    {
      id: "gmail",
      name: "Gmail",
      connected: gmailConnected,
      badge: gmailConnected
        ? draft.proactive.enabled
          ? "Watching"
          : "Linked"
        : "Not linked",
      icon: <GmailLogo size={28} />,
      accent: "border-[var(--color-border)] bg-[var(--color-background-muted)]",
    },
    {
      id: "instagram",
      name: "Instagram",
      connected: igConnected,
      badge: igConnected ? `@${draft.plugins.instagram.handle.replace(/^@/, "")}` : "Not linked",
      icon: <InstagramLogo size={28} />,
      accent: "border-[var(--color-border)] bg-[var(--color-background-muted)]",
    },
    {
      id: "youtube",
      name: "YouTube",
      connected: ytConnected,
      badge: ytConnected ? draft.plugins.youtube.handle || "Linked" : "Not linked",
      icon: <YouTubeLogo size={28} />,
      accent: "border-[var(--color-border)] bg-[var(--color-background-muted)]",
    },
    {
      id: "tiktok",
      name: "TikTok",
      connected: ttConnected,
      badge: ttConnected ? `@${draft.plugins.tiktok.handle.replace(/^@/, "")}` : "Not linked",
      icon: <TikTokLogo size={28} />,
      accent: "border-[var(--color-border)] bg-[var(--color-background-muted)]",
    },
    {
      id: "twitter",
      name: "X (Twitter)",
      connected: twConnected,
      badge: twConnected
        ? `@${(draft.plugins.twitter?.handle || "").replace(/^@/, "")}`
        : "Not linked",
      icon: <XLogo size={28} />,
      accent: "border-[var(--color-border)] bg-[var(--color-background-muted)]",
    },
    {
      id: "telegram",
      name: "Telegram",
      connected: tgConnected,
      badge: tgConnected ? "Active" : "Optional",
      icon: <TelegramLogo size={28} />,
      accent: "border-[var(--color-border)] bg-[var(--color-background-muted)]",
    },
    {
      id: "postiz",
      name: "Postiz",
      connected: postizConnected,
      badge: postizConnected ? "Connected" : "Optional",
      icon: <Plug className="h-5 w-5 text-[var(--color-text-success)]" />,
      accent: "border-emerald-400/30 bg-emerald-500/10",
    },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-semibold text-primary">
          Plugins
        </h1>
        <div className="flex items-center gap-2">
          <Button
            label="Test Brand Deal Ping"
            variant="secondary"
            size="sm"
            icon={
              simulatingAlert ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )
            }
            onClick={onSimulateAlert}
            isDisabled={simulatingAlert}
          />
          <Button
            label="Check Gmail Now"
            variant="primary"
            size="sm"
            icon={
              <RefreshCw
                className={`h-3.5 w-3.5 ${checkingInbox ? "animate-spin" : ""}`}
              />
            }
            onClick={onCheckGmail}
            isDisabled={checkingInbox}
          />
        </div>
      </div>

      {/* Plugin Cards Grid */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => {
          const active = expanded === c.id;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => setExpanded(c.id)}
              className={`flex flex-col justify-between rounded-2xl p-4 text-left transition ${
                active ? "hud-panel-active" : "hud-panel hover:border-[var(--color-border-emphasized)]"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-xl border ${c.accent}`}
                >
                  {c.icon}
                </div>
                <Badge
                  label={c.badge}
                  variant={c.connected ? "success" : "neutral"}
                />
              </div>
              <div className="mt-3">
                <div className="text-sm font-semibold text-primary">{c.name}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Plugin Configuration Panel */}
      <div className="hud-panel rounded-2xl p-5">
        {expanded === "gmail" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-primary">
                <Bell className="h-4 w-4 text-primary" /> Gmail
              </h2>
              <Switch
                label="Auto-Watch"
                value={draft.proactive.enabled}
                onChange={(checked) =>
                  setDraft({
                    ...draft,
                    proactive: {
                      ...draft.proactive,
                      enabled: checked,
                    },
                  })
                }
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-secondary">
                  Gmail Address
                </label>
                <input
                  value={draft.proactive.gmailAddress}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      proactive: {
                        ...draft.proactive,
                        gmailAddress: e.target.value,
                      },
                    })
                  }
                  placeholder="you@gmail.com"
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-secondary">
                  Google App Password (needs{" "}
                  <a
                    href="https://myaccount.google.com/signinoptions/two-step-verification"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary underline"
                  >
                    2-Step Verification
                  </a>{" "}
                  ·{" "}
                  <a
                    href="https://myaccount.google.com/apppasswords"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-primary underline"
                  >
                    create password
                  </a>
                  )
                </label>
                <input
                  type="password"
                  value={draft.proactive.gmailAppPassword}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      proactive: {
                        ...draft.proactive,
                        gmailAppPassword: e.target.value,
                      },
                    })
                  }
                  placeholder="xxxx xxxx xxxx xxxx"
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-4 text-xs text-primary">
                <label className="flex items-center gap-2">
                  <span>Poll every</span>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={draft.proactive.pollIntervalMin}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        proactive: {
                          ...draft.proactive,
                          pollIntervalMin: Number(e.target.value) || 5,
                        },
                      })
                    }
                    className="w-14 rounded-md border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2 py-1 text-center text-xs text-primary"
                  />
                  <span>min</span>
                </label>
                <Switch
                  label="Mac Desktop Notifications"
                  value={draft.proactive.macNotifications}
                  onChange={(checked) =>
                    setDraft({
                      ...draft,
                      proactive: {
                        ...draft.proactive,
                        macNotifications: checked,
                      },
                    })
                  }
                />
              </div>
              <button
                type="button"
                onClick={() => saveDraft(draft)}
                disabled={saving}
                className="hud-cta rounded-xl px-5 py-2 text-xs font-semibold"
              >
                {saving ? "Saving..." : "Connect & Save Gmail"}
              </button>
            </div>
          </div>
        )}

        {expanded === "instagram" && (
          <div className="space-y-4">
            <h2 className="text-sm font-semibold text-primary">
              Instagram
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-secondary">
                  Instagram Handle
                </label>
                <input
                  value={draft.plugins.instagram.handle}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      plugins: {
                        ...draft.plugins,
                        instagram: {
                          ...draft.plugins.instagram,
                          handle: e.target.value,
                          connected: Boolean(e.target.value.trim()),
                        },
                      },
                    })
                  }
                  placeholder="@yourhandle"
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-secondary">
                  Instagram Account ID (under username on Meta)
                </label>
                <input
                  value={draft.plugins.instagram.accountId}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      plugins: {
                        ...draft.plugins,
                        instagram: {
                          ...draft.plugins.instagram,
                          accountId: e.target.value,
                        },
                      },
                    })
                  }
                  placeholder="e.g. 17841400000000000"
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 font-mono text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-secondary">
                  Instagram Graph Access Token
                </label>
                <input
                  type="password"
                  value={draft.plugins.instagram.accessToken}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      plugins: {
                        ...draft.plugins,
                        instagram: {
                          ...draft.plugins.instagram,
                          accessToken: e.target.value,
                        },
                      },
                    })
                  }
                  placeholder="EAA... or IGAA..."
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleSyncInstagram}
                disabled={igSyncing}
                className="inline-flex items-center gap-1.5 rounded-xl border border-pink-400/35 bg-pink-500/10 px-4 py-2 text-xs font-semibold text-[var(--color-text-pink)] hover:bg-pink-500/20 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${igSyncing ? "animate-spin" : ""}`}
                />
                {igSyncing ? "Syncing..." : "Test & Sync Live Profile"}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await saveDraft(draft);
                  await handleSyncInstagram();
                }}
                disabled={saving}
                className="hud-cta rounded-xl px-5 py-2 text-xs font-semibold"
              >
                {saving ? "Saving..." : "Save & Sync Instagram"}
              </button>
            </div>

            {igLive && (
              <div className="mt-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-4">
                {igLive.error ? (
                  <div className="text-xs text-[var(--color-text-error)]">
                    Instagram API Error: {igLive.error}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-primary">
                          @{igLive.profile?.username}{" "}
                          {igLive.profile?.accountType && (
                            <span className="ml-1.5 rounded-full border border-pink-400/30 bg-pink-500/15 px-2 py-0.5 text-[10px] text-[var(--color-text-pink)]">
                              {igLive.profile.accountType}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs text-secondary">
                          {igLive.profile?.followersCount !== undefined
                            ? `${igLive.profile.followersCount.toLocaleString()} followers`
                            : "Connected"}{" "}
                          ·{" "}
                          {igLive.profile?.mediaCount !== undefined
                            ? `${igLive.profile.mediaCount} posts`
                            : `${igLive.media.length} recent items`}
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-text-success)]">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Live API
                        Verified
                      </span>
                    </div>

                    {igLive.media.length > 0 && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {igLive.media.slice(0, 4).map((m) => (
                          <a
                            key={m.id}
                            href={m.permalink || "#"}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] p-2.5 text-xs transition hover:border-[var(--color-border-emphasized)]"
                          >
                            <div className="flex items-center justify-between text-[10px] text-primary">
                              <span>{m.mediaType || "POST"}</span>
                              <span>
                                {m.likeCount !== undefined
                                  ? `${m.likeCount} likes`
                                  : ""}{" "}
                                {m.commentsCount !== undefined
                                  ? `· ${m.commentsCount} comments`
                                  : ""}
                              </span>
                            </div>
                            <div className="mt-1 line-clamp-2 text-primary">
                              {m.caption || "(No caption)"}
                            </div>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {expanded === "youtube" && (
          <div className="space-y-4">
            <h2 className="text-sm font-semibold text-primary">YouTube</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-secondary">
                  YouTube Handle
                </label>
                <input
                  value={draft.plugins.youtube.handle}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      plugins: {
                        ...draft.plugins,
                        youtube: {
                          ...draft.plugins.youtube,
                          handle: e.target.value,
                          connected: Boolean(e.target.value.trim()),
                        },
                      },
                    })
                  }
                  placeholder="@yourhandle"
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-secondary">
                  Channel URL
                </label>
                <input
                  value={draft.plugins.youtube.channelUrl}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      plugins: {
                        ...draft.plugins,
                        youtube: {
                          ...draft.plugins.youtube,
                          channelUrl: e.target.value,
                          connected: Boolean(
                            e.target.value.trim() || draft.plugins.youtube.handle
                          ),
                        },
                      },
                    })
                  }
                  placeholder="https://youtube.com/@yourhandle"
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => saveDraft(draft)}
                disabled={saving}
                className="hud-cta rounded-xl px-5 py-2 text-xs font-semibold"
              >
                {saving ? "Saving..." : "Save YouTube Plugin"}
              </button>
            </div>
          </div>
        )}

        {expanded === "tiktok" && (
          <div className="space-y-4">
            <h2 className="text-sm font-semibold text-primary">TikTok</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs text-secondary">
                  TikTok Handle
                </label>
                <input
                  value={draft.plugins.tiktok.handle || ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      plugins: {
                        ...draft.plugins,
                        tiktok: {
                          ...draft.plugins.tiktok,
                          handle: e.target.value,
                        },
                      },
                    })
                  }
                  placeholder="@yourhandle"
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-secondary">
                  Sandbox Client Key
                </label>
                <input
                  value={draft.plugins.tiktok.clientKey || ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      plugins: {
                        ...draft.plugins,
                        tiktok: {
                          ...draft.plugins.tiktok,
                          clientKey: e.target.value,
                        },
                      },
                    })
                  }
                  placeholder="sbaw..."
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 font-mono text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-secondary">
                  Sandbox Client Secret
                </label>
                <input
                  type="password"
                  value={draft.plugins.tiktok.clientSecret || ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      plugins: {
                        ...draft.plugins,
                        tiktok: {
                          ...draft.plugins.tiktok,
                          clientSecret: e.target.value,
                        },
                      },
                    })
                  }
                  placeholder="Paste Client Secret..."
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleSyncTikTok}
                disabled={ttSyncing}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] px-4 py-2 text-xs font-semibold text-primary hover:bg-[var(--color-overlay-hover)] disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${ttSyncing ? "animate-spin" : ""}`}
                />
                {ttSyncing ? "Syncing..." : "Test & Sync Live Profile"}
              </button>
              <button
                type="button"
                onClick={handleConnectTikTok}
                disabled={ttConnecting || saving}
                className="hud-cta rounded-xl px-5 py-2 text-xs font-semibold"
              >
                {ttConnecting ? "Opening TikTok..." : "Save & Connect TikTok"}
              </button>
            </div>

            {ttLive && (
              <div className="mt-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-4">
                {ttLive.error ? (
                  <div className="text-xs text-[var(--color-text-error)]">
                    TikTok API Error: {ttLive.error}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-primary">
                          {ttLive.profile?.displayName || draft.plugins.tiktok.handle || "TikTok"}
                        </div>
                        <div className="mt-0.5 text-xs text-secondary">
                          {ttLive.profile?.followerCount !== undefined
                            ? `${ttLive.profile.followerCount.toLocaleString()} followers`
                            : "Connected"}{" "}
                          ·{" "}
                          {ttLive.profile?.likesCount !== undefined
                            ? `${ttLive.profile.likesCount.toLocaleString()} likes`
                            : ""}{" "}
                          ·{" "}
                          {ttLive.profile?.videoCount !== undefined
                            ? `${ttLive.profile.videoCount} ${
                                ttLive.profile.videoCount === 1 ? "video" : "videos"
                              }`
                            : `${ttLive.videos.length} recent videos`}
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-text-success)]">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Live API
                        Verified
                      </span>
                    </div>

                    {ttLive.videos.length > 0 && (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {ttLive.videos.slice(0, 4).map((v) => (
                          <a
                            key={v.id}
                            href={v.shareUrl || "#"}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] p-2.5 text-xs transition hover:border-[var(--color-border-emphasized)]"
                          >
                            <div className="flex items-center justify-between text-[10px] text-primary">
                              <span>
                                {v.viewCount !== undefined
                                  ? `${v.viewCount.toLocaleString()} views`
                                  : "VIDEO"}
                              </span>
                              <span>
                                {v.likeCount !== undefined
                                  ? `${v.likeCount.toLocaleString()} likes`
                                  : ""}{" "}
                                {v.commentCount !== undefined
                                  ? `· ${v.commentCount} comments`
                                  : ""}
                              </span>
                            </div>
                            <div className="mt-1 line-clamp-2 text-primary">
                              {v.title || v.description || "(No caption)"}
                            </div>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {expanded === "twitter" && (
          <div className="space-y-4">
            <h2 className="text-sm font-semibold text-primary">X (Twitter)</h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-secondary">
                  X Handle
                </label>
                <input
                  value={draft.plugins.twitter?.handle || ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      plugins: {
                        ...draft.plugins,
                        twitter: {
                          connected: Boolean(e.target.value.trim()),
                          handle: e.target.value,
                          bearerToken: draft.plugins.twitter?.bearerToken || "",
                        },
                      },
                    })
                  }
                  placeholder="@yourhandle"
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-secondary">
                  X API Bearer Token (Optional, for live followers &amp; posts)
                </label>
                <input
                  type="password"
                  value={draft.plugins.twitter?.bearerToken || ""}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      plugins: {
                        ...draft.plugins,
                        twitter: {
                          connected: Boolean(
                            draft.plugins.twitter?.handle?.trim()
                          ),
                          handle: draft.plugins.twitter?.handle || "",
                          bearerToken: e.target.value,
                        },
                      },
                    })
                  }
                  placeholder="AAAA... (optional)"
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleSyncTwitter}
                disabled={twSyncing}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] px-4 py-2 text-xs font-semibold text-primary hover:bg-[var(--color-overlay-hover)] disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${twSyncing ? "animate-spin" : ""}`}
                />
                {twSyncing ? "Syncing..." : "Test & Sync X"}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await saveDraft(draft);
                  if (draft.plugins.twitter?.bearerToken) {
                    await handleSyncTwitter();
                  }
                }}
                disabled={saving}
                className="hud-cta rounded-xl px-5 py-2 text-xs font-semibold"
              >
                {saving ? "Saving..." : "Save X Plugin"}
              </button>
            </div>

            {twLive && (
              <div className="mt-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-4">
                {twLive.error ? (
                  <div className="text-xs text-[var(--color-text-error)]">
                    X API Error: {twLive.error}
                  </div>
                ) : twLive.profile ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-primary">
                        @{twLive.profile.username}
                      </div>
                      <div className="mt-0.5 text-xs text-secondary">
                        {twLive.profile.followersCount !== undefined
                          ? `${twLive.profile.followersCount.toLocaleString()} followers`
                          : "Connected"}
                        {twLive.profile.tweetCount !== undefined
                          ? ` · ${twLive.profile.tweetCount.toLocaleString()} posts`
                          : ""}
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-text-success)]">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Live Verified
                    </span>
                  </div>
                ) : (
                  <div className="text-xs text-secondary">
                    Handle linked (@{twLive.handle}). Add an X API Bearer Token to sync live followers.
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {expanded === "telegram" && (
          <div className="space-y-4">
            <h2 className="text-sm font-semibold text-primary">
              Telegram
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-secondary">
                  Telegram Bot Token (from @BotFather)
                </label>
                <input
                  type="password"
                  value={draft.proactive.telegramBotToken}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      proactive: {
                        ...draft.proactive,
                        telegramBotToken: e.target.value,
                      },
                    })
                  }
                  placeholder="123456:ABC-DEF..."
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-secondary">
                  Your Telegram Chat ID
                </label>
                <input
                  value={draft.proactive.telegramChatId}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      proactive: {
                        ...draft.proactive,
                        telegramChatId: e.target.value,
                      },
                    })
                  }
                  placeholder="e.g. 987654321"
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => saveDraft(draft)}
                disabled={saving}
                className="hud-cta rounded-xl px-5 py-2 text-xs font-semibold"
              >
                {saving ? "Saving..." : "Save Telegram Plugin"}
              </button>
            </div>
          </div>
        )}

        {expanded === "postiz" && (
          <div className="space-y-4">
            <h2 className="text-sm font-semibold text-primary">
              Postiz
            </h2>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-secondary">
                  Postiz API URL
                </label>
                <input
                  value={draft.postizApiUrl}
                  onChange={(e) =>
                    setDraft({ ...draft, postizApiUrl: e.target.value })
                  }
                  placeholder="https://api.postiz.com (or http://localhost:5000)"
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-secondary">
                  Postiz API Key
                </label>
                <input
                  type="password"
                  value={draft.postizApiKey}
                  onChange={(e) =>
                    setDraft({ ...draft, postizApiKey: e.target.value })
                  }
                  placeholder="Paste Postiz API key..."
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => saveDraft(draft)}
                disabled={saving}
                className="hud-cta rounded-xl px-5 py-2 text-xs font-semibold"
              >
                {saving ? "Saving..." : "Save Postiz Plugin"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
