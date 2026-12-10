"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  Bell,
  CheckCircle2,
  ExternalLink,
  Play,
  RefreshCw,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import {
  Badge,
  Button,
  SegmentedControl,
  SegmentedControlItem,
} from "@astryxdesign/core";
import {
  InstagramLogo,
  TikTokLogo,
  XLogo,
  YouTubeLogo,
} from "./SocialIcons";
import JarvisCommandCore, { type JarvisAgentNode } from "./JarvisCommandCore";

interface PostizChannelSummary {
  id: string;
  name: string;
  handle?: string;
  analyticsError?: string;
  newFollowers?: number;
  views?: number;
  likes?: number;
  comments?: number;
  reach?: number;
}

const compactNumber = (n: number) =>
  new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
import type {
  ContentCard,
  OutreachLead,
  ProactiveAlert,
  VideoJob,
} from "@/lib/types";

interface AnalyticsPayload {
  fetchedAt: string;
  totals: {
    followers: number;
    videosMade: number;
    runningJobs: number;
    activeProjects: number;
    confirmedScripts: number;
    scheduledCount: number;
    unreadAlerts: number;
    draftLeads: number;
    todaySpendUsd: number;
  };
  instagram: {
    connected: boolean;
    handle?: string;
    avgRecentLikes: number;
    error?: string;
    profile?: {
      username: string;
      followersCount?: number;
      followsCount?: number;
      mediaCount?: number;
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
  };
  tiktok: {
    connected: boolean;
    handle?: string;
    recentViews: number;
    error?: string;
    profile?: {
      displayName: string;
      followerCount?: number;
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
      createTime?: number;
    }[];
  };
  youtube: {
    connected: boolean;
    handle: string;
    channelUrl: string;
    error?: string;
    profile?: {
      title: string;
      handle: string;
      channelUrl: string;
      subscriberCount?: number;
      subscriberText?: string;
      videoCount?: number;
      videoCountText?: string;
    };
  };
  twitter?: {
    connected: boolean;
    handle: string;
    error?: string;
    profile?: {
      id: string;
      username: string;
      name?: string;
      followersCount?: number;
      tweetCount?: number;
    };
    tweets: {
      id: string;
      text: string;
      createdAt?: string;
      likeCount?: number;
      replyCount?: number;
      permalink: string;
    }[];
  };
  postiz?: {
    configured: boolean;
    connected: boolean;
    error?: string;
    analyticsDays: number;
    instagram?: PostizChannelSummary;
    tiktok?: PostizChannelSummary;
    youtube?: PostizChannelSummary;
    posts: {
      id: string;
      platform: string;
      content: string;
      publishDate?: string;
      state?: string;
      url?: string;
      metrics: { label: string; total: number }[];
    }[];
  };
  gmail: {
    connected: boolean;
    watching: boolean;
    address?: string;
    lastCheckedAt?: string;
  };
}

interface HomeDashboardProps {
  profile: {
    creatorName: string;
    studioName: string;
    initials: string;
  };
  agentNames?: Partial<Record<"chief" | "researcher" | "scriptwriter" | "editor" | "outreach", string>>;
  cards: ContentCard[];
  videoJobs: VideoJob[];
  alerts: ProactiveAlert[];
  leads: OutreachLead[];
  activeRoles?: string[];
  checkingInbox: boolean;
  onOpenProject: (cardId: string, tab?: "roughcut" | "script" | "research" | "publish") => void;
  onCreateProject: () => void;
  onOpenPlugins: () => void;
  onOpenViralLab: () => void;
  onOpenOutreach: () => void;
  onOpenAlerts: () => void;
  onCheckGmail: () => Promise<void>;
}

function getGreeting(name: string): string {
  const cleanName = name.trim();
  const suffix = cleanName ? `, ${cleanName}` : "";
  const hour = new Date().getHours();
  if (hour < 12) return `Good morning${suffix}`;
  if (hour < 18) return `Good afternoon${suffix}`;
  return `Good evening${suffix}`;
}

function formatDateHeader(): string {
  return new Date().toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "short",
  });
}

function formatShortDate(isoOrUnix?: string | number): string {
  if (!isoOrUnix) return "";
  const d =
    typeof isoOrUnix === "number" ? new Date(isoOrUnix * 1000) : new Date(isoOrUnix);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export default function HomeDashboard({
  profile,
  agentNames,
  cards,
  videoJobs,
  alerts,
  leads,
  activeRoles = [],
  checkingInbox,
  onOpenProject,
  onCreateProject,
  onOpenPlugins,
  onOpenViralLab,
  onOpenOutreach,
  onOpenAlerts,
  onCheckGmail,
}: HomeDashboardProps) {
  const [analytics, setAnalytics] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [postFilter, setPostFilter] = useState<"all" | "instagram" | "tiktok">("all");

  const loadAnalytics = async (force = false) => {
    if (force) setRefreshing(true);
    try {
      const res = await fetch(`/api/analytics${force ? "?refresh=1" : ""}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const json = (await res.json()) as AnalyticsPayload;
        setAnalytics(json);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadAnalytics(false);
  }, []);

  const unreadAlerts = alerts.filter((a) => a.status === "unread");
  const draftLeads = leads.filter((l) => l.status === "draft");
  const runningJobs = videoJobs.filter((j) => j.status === "running");

  // Build smart, honest "What should be done today" checklist from REAL state
  const actionItems: {
    id: string;
    priority: "urgent" | "ready" | "next";
    tag: string;
    title: string;
    subtitle: string;
    cta: string;
    onClick: () => void;
  }[] = [];

  if (unreadAlerts.length > 0) {
    actionItems.push({
      id: "alerts",
      priority: "urgent",
      tag: "Brand Deal",
      title: `${unreadAlerts.length} unread brand deal alert${unreadAlerts.length > 1 ? "s" : ""}`,
      subtitle: unreadAlerts[0].title || "Drafted replies are waiting for your 1-click approval.",
      cta: "Review Deal",
      onClick: onOpenAlerts,
    });
  }

  for (const job of runningJobs) {
    const card = cards.find((c) => c.id === job.cardId);
    actionItems.push({
      id: `running-${job.id}`,
      priority: "ready",
      tag: "Rendering Live",
      title: `Cutter is editing v${job.version || 1}: ${card?.title || job.title}`,
      subtitle: job.logs[job.logs.length - 1]?.message || "Working in the background...",
      cta: "Watch Progress",
      onClick: () => job.cardId && onOpenProject(job.cardId, "roughcut"),
    });
  }

  // Projects with finished rough cuts not yet scheduled
  const readyToPostCards = cards.filter((c) => {
    if (c.stage === "scheduled" || c.scheduledFor) return false;
    const job = videoJobs.find((j) => j.cardId === c.id);
    return Boolean(c.renderedVideoPath || (job?.status === "completed" && job.outputVideoPath));
  });

  for (const card of readyToPostCards.slice(0, 2)) {
    actionItems.push({
      id: `ready-${card.id}`,
      priority: "ready",
      tag: "Ready to Post",
      title: `Review & publish: ${card.title}`,
      subtitle: "Rough cut ready to review or publish.",
      cta: "Open Video",
      onClick: () => onOpenProject(card.id, "roughcut"),
    });
  }

  // Projects with confirmed scripts waiting on footage
  const needFootageCards = cards.filter((c) => {
    const hasCut =
      Boolean(c.renderedVideoPath) ||
      videoJobs.some((j) => j.cardId === c.id && j.outputVideoPath);
    return Boolean(c.script?.trim()) && !hasCut;
  });

  for (const card of needFootageCards.slice(0, 2)) {
    actionItems.push({
      id: `film-${card.id}`,
      priority: "next",
      tag: "Film & Cut",
      title: `Film & drop footage for: ${card.title}`,
      subtitle: "Script confirmed. Attach clips to edit.",
      cta: "Open Project",
      onClick: () => onOpenProject(card.id, "script"),
    });
  }

  if (draftLeads.length > 0) {
    actionItems.push({
      id: "outreach",
      priority: "next",
      tag: "Sponsors",
      title: `${draftLeads.length} sponsor pitch draft${draftLeads.length > 1 ? "s" : ""} ready`,
      subtitle: `Includes ${draftLeads.slice(0, 2).map((l) => l.brand).join(", ")}.`,
      cta: "Open Outreach",
      onClick: onOpenOutreach,
    });
  }

  if (actionItems.length === 0) {
    actionItems.push({
      id: "fresh-start",
      priority: "next",
      tag: "Start Creating",
      title: "Kick off today's next Reel / TikTok",
      subtitle: "Pitch an angle with Director or drop raw footage straight into Cutter.",
      cta: "New Project",
      onClick: onCreateProject,
    });
  }

  // Combine recent posts from Instagram + TikTok
  const recentPosts: {
    id: string;
    platform: "instagram" | "tiktok";
    title: string;
    metric1: string;
    metric2: string;
    date: string;
    sortTs: number;
    url?: string;
  }[] = [];

  if (analytics?.instagram.media) {
    for (const m of analytics.instagram.media) {
      recentPosts.push({
        id: `ig-${m.id}`,
        platform: "instagram",
        title: (m.caption || "(No caption)").replace(/\s+/g, " "),
        metric1: `${(m.likeCount ?? 0).toLocaleString()} likes`,
        metric2: `${(m.commentsCount ?? 0).toLocaleString()} comments`,
        date: formatShortDate(m.timestamp),
        sortTs: m.timestamp ? new Date(m.timestamp).getTime() : 0,
        url: m.permalink,
      });
    }
  }

  if (analytics?.tiktok.videos) {
    for (const v of analytics.tiktok.videos) {
      recentPosts.push({
        id: `tt-${v.id}`,
        platform: "tiktok",
        title: (v.title || v.description || "(No caption)").replace(/\s+/g, " "),
        metric1: `${(v.viewCount ?? 0).toLocaleString()} views`,
        metric2: `${(v.likeCount ?? 0).toLocaleString()} likes`,
        date: formatShortDate(v.createTime),
        sortTs: v.createTime ? v.createTime * 1000 : 0,
        url: v.shareUrl,
      });
    }
  }

  // Posts published through Postiz (Postiz cannot list older account history).
  for (const p of analytics?.postiz?.posts ?? []) {
    if (p.platform !== "instagram" && p.platform !== "tiktok") continue;
    if (p.state && p.state !== "PUBLISHED") continue;
    const m = (label: string) => p.metrics.find((x) => x.label.toLowerCase().includes(label))?.total;
    const views = m("view");
    const likes = m("like");
    const comments = m("comment");
    recentPosts.push({
      id: `pz-${p.id}`,
      platform: p.platform,
      title: p.content || "(No caption)",
      metric1: views !== undefined ? `${views.toLocaleString()} views` : `${(likes ?? 0).toLocaleString()} likes`,
      metric2:
        views !== undefined
          ? `${(likes ?? 0).toLocaleString()} likes`
          : `${(comments ?? 0).toLocaleString()} comments`,
      date: formatShortDate(p.publishDate),
      sortTs: p.publishDate ? new Date(p.publishDate).getTime() : 0,
      url: p.url,
    });
  }

  recentPosts.sort((a, b) => b.sortTs - a.sortTs);
  const filteredPosts =
    postFilter === "all"
      ? recentPosts
      : recentPosts.filter((p) => p.platform === postFilter);

  const igFollowers = analytics?.instagram.profile?.followersCount;
  const ttFollowers = analytics?.tiktok.profile?.followerCount;
  const ytSubscribers = analytics?.youtube.profile?.subscriberCount;
  const ytVideoCount = analytics?.youtube.profile?.videoCount;
  const twFollowers = analytics?.twitter?.profile?.followersCount;
  const twConnected = Boolean(analytics?.twitter?.connected);
  const totalAudience =
    (igFollowers ?? 0) +
    (ttFollowers ?? 0) +
    (ytSubscribers ?? 0) +
    (twFollowers ?? 0);

  const confirmedScriptsCount = cards.filter((c) => Boolean(c.script?.trim())).length;
  const videosMadeCount =
    analytics?.totals.videosMade ??
    videoJobs.filter((j) => j.status === "completed").length;
  const pzIg = analytics?.instagram.connected ? undefined : analytics?.postiz?.instagram;
  const pzTt = analytics?.tiktok.connected ? undefined : analytics?.postiz?.tiktok;
  const pzDays = analytics?.postiz?.analyticsDays ?? 30;
  const connectedChannelsCount =
    (analytics?.instagram.connected || pzIg ? 1 : 0) +
    (analytics?.tiktok.connected || pzTt ? 1 : 0) +
    (analytics?.youtube.connected ? 1 : 0) +
    (twConnected ? 1 : 0);
  const totalChannelsCount = twConnected ? 4 : 3;

  const firstReadyCard = readyToPostCards[0] || cards[0];
  const firstScriptCard = needFootageCards[0] || cards.find((c) => c.script?.trim()) || cards[0];

  const directorBusy = activeRoles.includes("chief");
  const scoutBusy = activeRoles.includes("researcher") || refreshing;
  const scriptBusy = activeRoles.includes("scriptwriter");
  const cutterBusy = activeRoles.includes("editor") || runningJobs.length > 0;
  const outreachBusy = activeRoles.includes("outreach") || checkingInbox;

  const jarvisAgents: JarvisAgentNode[] = [
    {
      id: "director",
      name: agentNames?.chief?.trim() || "Director",
      role: "Head Agent",
      modelLabel: "ChatGPT Plus · Orchestrator",
      statusText:
        directorBusy
          ? "Thinking in chat..."
          : runningJobs.length > 0
          ? "Coordinating live render"
          : unreadAlerts.length > 0
          ? `${unreadAlerts.length} brand deal alert(s)`
          : "All 5 specialists standing by",
      detailText:
        directorBusy
          ? "Director is actively replying to your latest message right now..."
          : totalAudience > 0
          ? `Tracking ${totalAudience.toLocaleString()} followers across your channels · ${actionItems.length} action(s) today.`
          : "All 5 specialist agents ready.",
      accentHex: "#b794f4",
      active: directorBusy || runningJobs.length > 0 || checkingInbox,
      ctaLabel: "Open Studio",
      onAction: () => (cards[0] ? onOpenProject(cards[0].id) : onCreateProject()),
    },
    {
      id: "scout",
      name: agentNames?.researcher?.trim() || "Scout",
      role: "Research & Intel",
      modelLabel: "ChatGPT Plus · YT + Socials",
      statusText: scoutBusy
        ? "Researching live..."
        : igFollowers !== undefined
        ? [
            `IG ${(igFollowers / 1000).toFixed(1)}K`,
            ttFollowers !== undefined ? `TT ${ttFollowers.toLocaleString()}` : null,
            ytSubscribers !== undefined ? `YT ${ytSubscribers.toLocaleString()}` : null,
          ]
            .filter(Boolean)
            .join(" · ")
        : "Ready to scout angles",
      detailText: `Synced ${analytics?.instagram.media.length ?? 0} recent Instagram posts and ${analytics?.tiktok.videos.length ?? 0} TikToks. Open Viral Lab to break down outliers.`,
      accentHex: "#6cc8ff",
      badge: scoutBusy
        ? "THINKING"
        : analytics?.instagram.connected || analytics?.tiktok.connected
        ? "LIVE"
        : undefined,
      active: scoutBusy,
      ctaLabel: "Open Viral Lab",
      onAction: onOpenViralLab,
    },
    {
      id: "script",
      name: agentNames?.scriptwriter?.trim() || "Script",
      role: "Hooks & Voice",
      modelLabel: "Claude Sonnet · Voice",
      statusText: scriptBusy
        ? "Drafting in your voice..."
        : `${confirmedScriptsCount} confirmed script${confirmedScriptsCount === 1 ? "" : "s"}`,
      detailText:
        confirmedScriptsCount > 0
          ? `${confirmedScriptsCount} confirmed script${confirmedScriptsCount === 1 ? "" : "s"} ready to film.`
          : "No confirmed scripts yet. Pitch an idea with Director.",
      accentHex: "#f7cf3d",
      badge: scriptBusy
        ? "WRITING"
        : confirmedScriptsCount > 0
        ? `${confirmedScriptsCount} READY`
        : undefined,
      active: scriptBusy,
      ctaLabel: "View Script",
      onAction: () =>
        firstScriptCard ? onOpenProject(firstScriptCard.id, "script") : onCreateProject(),
    },
    {
      id: "cutter",
      name: agentNames?.editor?.trim() || "Cutter",
      role: "Autonomous Editor",
      modelLabel: "Claude Opus · HyperFrames",
      statusText:
        runningJobs.length > 0
          ? `Rendering v${runningJobs[0].version || 1}...`
          : cutterBusy
          ? "Reviewing edit..."
          : `${videosMadeCount} rough cut${videosMadeCount === 1 ? "" : "s"} made`,
      detailText:
        runningJobs.length > 0
          ? runningJobs[0].logs[runningJobs[0].logs.length - 1]?.message ||
            "Rendering video edit autonomously right now..."
          : `${videosMadeCount} finished edit(s) ready to review in-app or reveal in Premiere Pro.`,
      accentHex: "#f96f5d",
      badge: runningJobs.length > 0 ? "RENDERING" : cutterBusy ? "WORKING" : videosMadeCount > 0 ? `${videosMadeCount} CUTS` : undefined,
      active: cutterBusy,
      ctaLabel: "Review Cuts",
      onAction: () =>
        firstReadyCard ? onOpenProject(firstReadyCard.id, "roughcut") : onCreateProject(),
    },
    {
      id: "thumbnail",
      name: agentNames?.outreach?.trim() || "Outreach",
      role: "Brand Deals Watcher",
      modelLabel: "Claude Sonnet · Gmail",
      statusText: outreachBusy
        ? "Drafting your plan..."
        : unreadAlerts.length > 0
        ? `${unreadAlerts.length} brand deal${unreadAlerts.length === 1 ? "" : "s"} waiting!`
        : analytics?.gmail.watching
        ? "Watching Gmail live"
        : `${draftLeads.length} outreach drafts`,
      detailText: outreachBusy
        ? "Outreach is replying in chat..."
        : unreadAlerts.length > 0
        ? `Incoming: "${unreadAlerts[0].title}". 3 reply drafts ready.`
        : analytics?.gmail.watching
        ? `Watching ${analytics.gmail.address || "Gmail"} for brand deals.`
        : "Connect Gmail in Plugins to watch for brand deals.",
      accentHex: "#f69ec4",
      badge: outreachBusy
        ? "THINKING"
        : unreadAlerts.length > 0
        ? `${unreadAlerts.length} NEW`
        : analytics?.gmail.watching
        ? "WATCHING"
        : undefined,
      active: outreachBusy,
      alerting: unreadAlerts.length > 0,
      ctaLabel: unreadAlerts.length > 0 ? "Review Deal" : "Open Outreach",
      onAction: unreadAlerts.length > 0 ? onOpenAlerts : onOpenOutreach,
    },
    {
      id: "publisher",
      name: "Publisher",
      role: "Multi-Platform Ship",
      modelLabel: `${connectedChannelsCount}/${totalChannelsCount} Channels Linked`,
      statusText:
        connectedChannelsCount > 0
          ? `${[
              analytics?.instagram.connected ? "IG" : null,
              analytics?.tiktok.connected ? "TT" : null,
              analytics?.youtube.connected ? "YT" : null,
              twConnected ? "X" : null,
            ]
              .filter(Boolean)
              .join(" · ")} connected`
          : "Link channels in Plugins",
      detailText:
        readyToPostCards.length > 0
          ? `${readyToPostCards.length} rough cut(s) ready to package with captions and publish.`
          : "Channels linked and standing by.",
      accentHex: "#63e675",
      badge:
        connectedChannelsCount > 0
          ? `${connectedChannelsCount}/${totalChannelsCount} LIVE`
          : undefined,
      active: false,
      ctaLabel: "Manage Plugins",
      onAction: onOpenPlugins,
    },
  ];

  return (
    <div className="h-full overflow-y-auto p-5 lg:p-6">
      <div className="mx-auto max-w-6xl space-y-5">
        {/* J.A.R.V.I.S. HOLOGRAPHIC AGENT COMMAND CORE */}
        <JarvisCommandCore
          initials={profile.initials || "AL"}
          greeting={getGreeting(profile.creatorName)}
          dateLabel={formatDateHeader()}
          totalAudience={totalAudience}
          activeHeadline={`Tracking ${totalAudience.toLocaleString()} followers · ${actionItems.length} item(s) on your radar today.`}
          agents={jarvisAgents}
          directorActive={runningJobs.length > 0 || checkingInbox || refreshing}
          checkingInbox={checkingInbox}
          refreshing={refreshing}
          onCheckGmail={onCheckGmail}
          onRefreshStats={() => loadAnalytics(true)}
          onCreateProject={onCreateProject}
          onOpenDirector={() =>
            cards[0] ? onOpenProject(cards[0].id) : onCreateProject()
          }
        />

        {/* TOP LIVE METRIC CARDS */}
        <section
          className={`grid grid-cols-1 gap-3.5 sm:grid-cols-2 ${
            twConnected ? "xl:grid-cols-5" : "xl:grid-cols-4"
          }`}
        >
          {/* 1. Instagram */}
          <div className="hud-panel flex flex-col justify-between rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <InstagramLogo size={32} />
                <div>
                  <div className="text-xs font-semibold text-primary">Instagram</div>
                  <div className="text-[10px] text-secondary">
                    {analytics?.instagram.profile?.username
                      ? `@${analytics.instagram.profile.username}`
                      : pzIg?.handle
                      ? `@${pzIg.handle} · via Postiz`
                      : analytics?.instagram.handle
                      ? `@${analytics.instagram.handle.replace(/^@/, "")}`
                      : "Not linked"}
                  </div>
                </div>
              </div>
              <Badge
                label={loading ? "..." : analytics?.instagram.connected || pzIg ? "Live" : "Offline"}
                variant={analytics?.instagram.connected || pzIg ? "success" : "neutral"}
              />
            </div>
            {pzIg && !loading ? (
              <div className="mt-4">
                <div className="text-2xl font-bold tracking-tight text-primary">
                  {pzIg.views !== undefined ? compactNumber(pzIg.views) : "-"}
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-secondary">
                  <span>Views · last {pzDays}d</span>
                  {pzIg.newFollowers !== undefined ? (
                    <span className="text-[var(--color-brand)]">
                      +{pzIg.newFollowers.toLocaleString()} followers
                    </span>
                  ) : null}
                </div>
              </div>
            ) : (
            <div className="mt-4">
              <div className="text-2xl font-bold tracking-tight text-primary">
                {loading
                  ? "-"
                  : igFollowers !== undefined
                  ? igFollowers.toLocaleString()
                  : "-"}
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] text-secondary">
                <span>
                  {analytics?.instagram.profile?.mediaCount !== undefined
                    ? `${analytics.instagram.profile.mediaCount} ${
                        analytics.instagram.profile.mediaCount === 1 ? "post" : "posts"
                      }`
                    : "Followers"}
                </span>
                {analytics?.instagram.avgRecentLikes ? (
                  <span className="text-[var(--color-text-pink)]">
                    ~{analytics.instagram.avgRecentLikes} avg likes
                  </span>
                ) : null}
              </div>
            </div>
            )}
          </div>

          {/* 2. TikTok */}
          <div className="hud-panel flex flex-col justify-between rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <TikTokLogo size={32} />
                <div>
                  <div className="text-xs font-semibold text-primary">TikTok</div>
                  <div className="text-[10px] text-secondary">
                    {analytics?.tiktok.profile?.displayName
                      ? `@${analytics.tiktok.profile.displayName}`
                      : pzTt?.name
                      ? `@${pzTt.handle || pzTt.name} · via Postiz`
                      : analytics?.tiktok.handle
                      ? `@${analytics.tiktok.handle.replace(/^@/, "")}`
                      : "Not linked"}
                  </div>
                </div>
              </div>
              <Badge
                label={loading ? "..." : analytics?.tiktok.connected || pzTt ? "Live" : "Offline"}
                variant={analytics?.tiktok.connected || pzTt ? "success" : "neutral"}
              />
            </div>
            {pzTt && !loading ? (
              <div className="mt-4">
                <div className="text-2xl font-bold tracking-tight text-primary">
                  {pzTt.views !== undefined ? compactNumber(pzTt.views) : "-"}
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-secondary">
                  <span>Recent video views</span>
                  {pzTt.likes !== undefined ? (
                    <span className="text-primary">{compactNumber(pzTt.likes)} likes</span>
                  ) : null}
                </div>
              </div>
            ) : (
            <div className="mt-4">
              <div className="text-2xl font-bold tracking-tight text-primary">
                {loading
                  ? "-"
                  : ttFollowers !== undefined
                  ? ttFollowers.toLocaleString()
                  : "-"}
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] text-secondary">
                <span>
                  {analytics?.tiktok.profile?.likesCount !== undefined
                    ? `${analytics.tiktok.profile.likesCount.toLocaleString()} total likes`
                    : "Followers"}
                </span>
                {analytics?.tiktok.profile?.videoCount !== undefined ? (
                  <span className="text-primary">
                    {analytics.tiktok.profile.videoCount}{" "}
                    {analytics.tiktok.profile.videoCount === 1 ? "video" : "videos"}
                  </span>
                ) : null}
              </div>
            </div>
            )}
          </div>

          {/* 3. YouTube */}
          <div className="hud-panel flex flex-col justify-between rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <YouTubeLogo size={32} />
                <div>
                  <div className="text-xs font-semibold text-primary">YouTube</div>
                  <div className="text-[10px] text-secondary">
                    {analytics?.youtube.profile?.handle ||
                      analytics?.youtube.handle ||
                      "Not linked"}
                  </div>
                </div>
              </div>
              <Badge
                label={
                  loading
                    ? "..."
                    : analytics?.youtube.connected && ytSubscribers !== undefined
                    ? "Live"
                    : analytics?.youtube.connected
                    ? "Linked"
                    : "Offline"
                }
                variant={analytics?.youtube.connected ? "success" : "neutral"}
              />
            </div>
            <div className="mt-4">
              <div className="text-2xl font-bold tracking-tight text-primary">
                {loading
                  ? "-"
                  : ytSubscribers !== undefined
                  ? ytSubscribers.toLocaleString()
                  : "-"}
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] text-secondary">
                <span>Subscribers</span>
                {ytVideoCount !== undefined ? (
                  <span className="text-primary">
                    {ytVideoCount} {ytVideoCount === 1 ? "video" : "videos"}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {/* 3b. X (Twitter) when connected */}
          {twConnected && (
            <div className="hud-panel flex flex-col justify-between rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <XLogo size={32} />
                  <div>
                    <div className="text-xs font-semibold text-primary">X</div>
                    <div className="text-[10px] text-secondary">
                      @{analytics?.twitter?.profile?.username || analytics?.twitter?.handle?.replace(/^@/, "")}
                    </div>
                  </div>
                </div>
                <Badge
                  label={
                    loading
                      ? "..."
                      : twFollowers !== undefined
                      ? "Live"
                      : "Linked"
                  }
                  variant="success"
                />
              </div>
              <div className="mt-4">
                <div className="text-2xl font-bold tracking-tight text-primary">
                  {loading
                    ? "-"
                    : twFollowers !== undefined
                    ? twFollowers.toLocaleString()
                    : "-"}
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-secondary">
                  <span>Followers</span>
                  {analytics?.twitter?.profile?.tweetCount !== undefined ? (
                    <span className="text-primary">
                      {analytics.twitter.profile.tweetCount.toLocaleString()} posts
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
          )}

          {/* 4. Brand Deals */}
          <div className="hud-panel flex flex-col justify-between rounded-2xl p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-emerald-400/30 bg-emerald-500/10">
                  <Bell className="h-4 w-4 text-[var(--color-text-success)]" />
                </span>
                <div className="text-xs font-semibold text-primary">
                  Brand Deals
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenPlugins}
                className="text-[10px] font-medium text-secondary hover:text-primary"
              >
                Plugins
              </button>
            </div>
            <div className="mt-4">
              <div className="text-2xl font-bold tracking-tight text-primary">
                {unreadAlerts.length}{" "}
                <span className="text-sm font-normal text-secondary">
                  new
                </span>
              </div>
              <div className="mt-1 flex items-center justify-between text-[11px] text-secondary">
                <span>
                  {draftLeads.length} outreach{" "}
                  {draftLeads.length === 1 ? "draft" : "drafts"}
                </span>
                <span
                  className={
                    analytics?.gmail.watching
                      ? "text-[var(--color-text-success)]"
                      : "text-secondary"
                  }
                >
                  {analytics?.gmail.watching
                    ? "Watching"
                    : analytics?.gmail.connected
                    ? "Connected"
                    : "Not linked"}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* MAIN 2-COLUMN BODY: TODAY'S ACTION PLAN + RECENT LIVE POSTS */}
        <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* LEFT: WHAT SHOULD BE DONE TODAY */}
          <div className="space-y-4 xl:col-span-7">
            <div className="hud-panel rounded-2xl p-5">
              <div className="mb-3.5 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-primary">
                  <Sparkles className="h-4 w-4 text-[var(--color-text-warning)]" />
                  What Should Be Done Today
                </h2>
                <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2.5 py-0.5 text-[10px] font-medium text-primary">
                  {actionItems.length} action{actionItems.length === 1 ? "" : "s"}
                </span>
              </div>

              <div className="space-y-2.5">
                {actionItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3.5 transition hover:border-[var(--color-border-emphasized)]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            item.priority === "urgent"
                              ? "border border-pink-400/35 bg-pink-500/15 text-[var(--color-text-pink)]"
                              : item.priority === "ready"
                              ? "border border-emerald-400/35 bg-emerald-500/15 text-[var(--color-text-success)]"
                              : "border border-yellow-400/30 bg-yellow-400/10 text-[var(--color-text-warning)]"
                          }`}
                        >
                          {item.tag}
                        </span>
                        <span className="truncate text-xs font-semibold text-primary">
                          {item.title}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-[11px] text-secondary">
                        {item.subtitle}
                      </p>
                    </div>
                    <Button
                      label={item.cta}
                      variant="secondary"
                      size="sm"
                      endContent={<ArrowRight className="h-3 w-3" />}
                      onClick={item.onClick}
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* ACTIVE PROJECTS PIPELINE SNAPSHOT */}
            <div className="hud-panel rounded-2xl p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-primary">
                  Jump Back Into a Project
                </h2>
                <button
                  type="button"
                  onClick={onCreateProject}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  + New Project
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {cards.slice(0, 6).map((card) => {
                  const job = videoJobs.find((j) => j.cardId === card.id);
                  const hasCut = Boolean(
                    card.renderedVideoPath ||
                      (job?.status === "completed" && job.outputVideoPath)
                  );
                  const isRunning = job?.status === "running";
                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => onOpenProject(card.id)}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3.5 py-2.5 text-left transition hover:border-[var(--color-border-emphasized)]"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-primary">
                          {card.title}
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-secondary">
                          {isRunning ? (
                            <span className="text-primary">Cutter rendering...</span>
                          ) : hasCut ? (
                            <span className="inline-flex items-center gap-1 text-[var(--color-text-success)]">
                              <Play className="h-2.5 w-2.5 fill-current" /> Rough cut ready
                            </span>
                          ) : card.script ? (
                            <span className="inline-flex items-center gap-1 text-[var(--color-text-warning)]">
                              <CheckCircle2 className="h-2.5 w-2.5" /> Confirmed script
                            </span>
                          ) : (
                            <span>Drafting</span>
                          )}
                        </div>
                      </div>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-secondary" />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* RIGHT: LIVE RECENT POSTS (INSTAGRAM + TIKTOK) */}
          <div className="hud-panel flex flex-col rounded-2xl p-5 xl:col-span-5">
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-primary">
                <TrendingUp className="h-4 w-4 text-primary" />
                Recent Live Posts
              </h2>
              <SegmentedControl
                value={postFilter}
                onChange={(v) => setPostFilter(v as "all" | "instagram" | "tiktok")}
                label="Filter posts by platform"
                size="sm"
              >
                <SegmentedControlItem value="all" label="All" />
                <SegmentedControlItem value="instagram" label="Instagram" />
                <SegmentedControlItem value="tiktok" label="TikTok" />
              </SegmentedControl>
            </div>

            {loading ? (
              <div className="flex flex-1 items-center justify-center py-12 text-xs text-secondary">
                <RefreshCw className="mr-2 h-3.5 w-3.5 animate-spin text-primary" />
                Syncing Instagram &amp; TikTok...
              </div>
            ) : filteredPosts.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--color-border)] p-6 text-center text-xs text-secondary">
                <p>No live posts synced for this filter yet.</p>
                <button
                  type="button"
                  onClick={onOpenPlugins}
                  className="mt-2 text-primary underline"
                >
                  Check Plugins
                </button>
              </div>
            ) : (
              <div className="space-y-2.5 overflow-y-auto pr-0.5">
                {filteredPosts.slice(0, 7).map((post) => (
                  <a
                    key={post.id}
                    href={post.url || "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group block rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3 transition hover:border-[var(--color-border-emphasized)]"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-primary">
                        {post.platform === "instagram" ? (
                          <InstagramLogo size={15} />
                        ) : (
                          <TikTokLogo size={15} />
                        )}
                        {post.platform === "instagram" ? "Instagram" : "TikTok"}
                      </span>
                      <span className="flex items-center gap-1.5 text-secondary">
                        <span>{post.date}</span>
                        <ExternalLink className="h-2.5 w-2.5 opacity-0 transition group-hover:opacity-100" />
                      </span>
                    </div>
                    <p className="mt-1.5 line-clamp-2 text-xs text-primary">
                      {post.title}
                    </p>
                    <div className="mt-2 flex items-center gap-3 text-[11px] font-medium text-primary">
                      <span>{post.metric1}</span>
                      <span className="text-zinc-600">·</span>
                      <span className="text-primary">{post.metric2}</span>
                    </div>
                  </a>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
