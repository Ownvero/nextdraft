import { contextBudget, estimateTokens, fitText } from "./context-budget";
import { selectMemories } from "./creator-memory";
import { honestyGuidance, isStrategyTurn, selectHistory, strategyGuidance } from "./conversation";
import { refreshSummary } from "./thread-summary";
import { terms } from "./relevance";
import { STRATEGY_THREAD } from "./threads";
import { callLlm } from "./llm";
import { scrubSecretsFromText } from "./redact";
import {
  makeId,
  readBrainFiles,
  readDb,
  readPersona,
  writeDb,
} from "./store";
import { fetchFreshYouTubeResearch } from "./youtube-research";
import { fetchLiveYouTubeData } from "./youtube";
import type { ChatFile } from "./attachment-types";
import { filesForTurn } from "./attachments";
import { fetchLiveInstagramData } from "./instagram";
import { fetchLiveTikTokData } from "./tiktok";
import {
  extractVideoUrlsFromText,
  inspectVideoUrl,
} from "./video-inspector";
import type { AgentRole, ChatMessage, ContentCard, TurnDiagnostics, VideoJob } from "./types";

/** Template lines nobody filled in look like facts with the answer missing, so leave them out. */
export function filledIn(markdown: string): string {
  const lines = markdown.split("\n").filter((line) => !/^\s*[-*]\s+[^:]{1,60}:\s*[$£€]?\s*$/.test(line));
  // Then drop any heading left with nothing under it.
  return lines
    .filter((line, i) => {
      const level = line.match(/^(#+)\s/)?.[1].length;
      if (!level || level === 1) return true;
      const next = lines.slice(i + 1).find((l) => l.trim());
      return Boolean(next && (next.match(/^(#+)\s/)?.[1].length ?? 99) > level);
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function buildScopedBrainContext(role: AgentRole): string {
  const brainFiles = readBrainFiles();
  // Always include permanent Creator Brain memory.md plus role-specific docs
  const relevantNames: Record<AgentRole, string[]> = {
    chief: ["memory", "voice", "audience", "sponsorships", "visual-style"],
    researcher: ["memory", "audience", "voice"],
    scriptwriter: ["memory", "voice", "audience"],
    outreach: ["memory", "sponsorships", "audience"],
    editor: ["memory", "visual-style", "voice"],
  };

  const allowed = relevantNames[role];
  const selected = allowed
    .map((name) => brainFiles.find((f) => f.name === name))
    .filter((f): f is NonNullable<typeof f> => Boolean(f));
  if (selected.length === 0) return "";

  return (
    "\n\n---\n# SHARED BRAND BRAIN & CREATOR MEMORY\n" +
    selected.map((f) => `## ${f.filename}\n${filledIn(f.content)}`).join("\n\n")
  );
}

const SOCIAL_TOPIC =
  /youtube|tiktok|instagram|\b(?:yt|ig|followers?|subs|subscribers?|channel|uploads?|uploaded|posted|analytics|views|stats|my account|plugins?|best performing)\b|\b(?:my|our|last|latest|recent|newest|first|oldest|earliest|top|best)\s+(?:\w+\s+){0,2}(?:videos?|posts?|reels?|shorts?)\b/i;

// Looking things up takes time and fills the prompt, so a passing mention of trends isn't enough.
const OUTSIDE_RESEARCH =
  /\b(?:find|look (?:up|for|into)|search|research|show me|check|compare|analy[sz]e|who else|which (?:creators|channels|videos)|what(?:['’]s| is| are)?)\b[^.!?\n]{0,80}\b(?:similar videos|videos|outliers?|competitors?|trending|trends?|viral|other creators?|channels?)\b|\b(?:performed really well|done really well)\b/i;

/**
 * Does this turn need live account data? Short follow-ups ("check it again")
 * rarely name the platform, so they inherit the topic of the recent messages.
 */
export function wantsSocialData(userPrompt: string, recentUserMessages: string[] = []): boolean {
  if (SOCIAL_TOPIC.test(userPrompt)) return true;
  return userPrompt.trim().length <= 80 && recentUserMessages.slice(-3).some((m) => SOCIAL_TOPIC.test(m));
}

export async function buildLiveSocialContext(
  userPrompt: string,
  recentUserMessages: string[] = []
): Promise<string> {
  if (!wantsSocialData(userPrompt, recentUserMessages)) return "";
  const lower = userPrompt.toLowerCase();

  const db = readDb();
  const sections: string[] = [];
  const wantsHistory = /\b(first|oldest|earliest|all|history|best|top|ever|most liked|most viewed)\b/.test(
    lower
  );

  if (db.settings.plugins.tiktok.accessToken) {
    const tt = await fetchLiveTikTokData({ maxPages: wantsHistory ? 10 : 1 });
    if (tt.connected && tt.profile) {
      const sorted = [...tt.videos].sort(
        (a, b) => (a.createTime || 0) - (b.createTime || 0)
      );
      const oldest = sorted.slice(0, 3);
      const newest = [...sorted].reverse().slice(0, 6);
      const topByViews = [...tt.videos]
        .sort((a, b) => (b.viewCount || 0) - (a.viewCount || 0))
        .slice(0, 3);

      const fmt = (v: (typeof tt.videos)[number]) => {
        const dt = v.createTime
          ? new Date(v.createTime * 1000).toISOString().slice(0, 10)
          : "unknown date";
        const text = (v.title || v.description || "(No caption)").replace(/\s+/g, " ").slice(0, 140);
        return `- [${dt}] "${text}" | views: ${v.viewCount ?? "?"} | likes: ${v.likeCount ?? "?"} | comments: ${v.commentCount ?? "?"} | url: ${v.shareUrl || "n/a"}`;
      };

      sections.push(
        `## LIVE CONNECTED TIKTOK ACCOUNT (${tt.profile.displayName})\n` +
          `Followers: ${tt.profile.followerCount ?? "?"} | Following: ${tt.profile.followingCount ?? "?"} | Total Likes: ${tt.profile.likesCount ?? "?"} | Total Videos: ${tt.profile.videoCount ?? "?"} | Fetched Videos: ${tt.videos.length}\n` +
          (oldest.length
            ? `\nOldest / First Posts Fetched:\n${oldest.map(fmt).join("\n")}\n`
            : "") +
          (newest.length
            ? `\nMost Recent Posts:\n${newest.map(fmt).join("\n")}\n`
            : "") +
          (topByViews.length
            ? `\nTop Performing by Views:\n${topByViews.map(fmt).join("\n")}\n`
            : "")
      );
    }
  }

  if (db.settings.plugins.instagram.accessToken) {
    const ig = await fetchLiveInstagramData({
      maxItems: wantsHistory ? 200 : 12,
    });
    if (ig.connected && ig.profile) {
      const sortedIg = [...ig.media].sort((a, b) => {
        const ta = a.timestamp ? new Date(a.timestamp).getTime() : 0;
        const tb = b.timestamp ? new Date(b.timestamp).getTime() : 0;
        return ta - tb;
      });
      const oldestIg = sortedIg.slice(0, 5);
      const newestIg = [...sortedIg].reverse().slice(0, 8);
      const topIg = [...ig.media]
        .sort((a, b) => (b.likeCount || 0) - (a.likeCount || 0))
        .slice(0, 5);

      const fmtIg = (m: (typeof ig.media)[number]) => {
        const dt = m.timestamp ? m.timestamp.slice(0, 10) : "unknown date";
        const cap = (m.caption || "(No caption)").replace(/\s+/g, " ").slice(0, 140);
        return `- [${dt}] (${m.mediaType || "POST"}) "${cap}" | likes: ${m.likeCount ?? "?"} | comments: ${m.commentsCount ?? "?"} | url: ${m.permalink || "n/a"}`;
      };
      sections.push(
        `## LIVE CONNECTED INSTAGRAM ACCOUNT (@${ig.profile.username})\n` +
          `Followers: ${ig.profile.followersCount ?? "?"} | Following: ${ig.profile.followsCount ?? "?"} | Total Posts: ${ig.profile.mediaCount ?? "?"} | Fetched Full History Count: ${ig.media.length}\n` +
          (oldestIg.length
            ? `\nOldest / First-Ever Instagram Posts:\n${oldestIg.map(fmtIg).join("\n")}\n`
            : "") +
          (newestIg.length
            ? `\nMost Recent Reels & Posts:\n${newestIg.map(fmtIg).join("\n")}\n`
            : "") +
          (topIg.length
            ? `\nTop Performing Instagram Posts by Likes:\n${topIg.map(fmtIg).join("\n")}\n`
            : "")
      );
    }
  }

  const { youtube, tiktok, instagram } = db.settings.plugins;
  const ytLinked = Boolean(youtube.handle || youtube.channelUrl);
  if (ytLinked) {
    const yt = await fetchLiveYouTubeData({ includeVideos: true });
    const videos = yt.videos ?? [];
    const fmtYt = (v: (typeof videos)[number]) => {
      const about = (v.description || "").replace(/\s+/g, " ").slice(0, 200);
      return `- [${v.publishedAt?.slice(0, 10) ?? "unknown date"}] "${v.title}" | views: ${v.viewCount ?? "?"} | likes: ${v.likeCount ?? "?"} | url: ${v.url}${about ? ` | description: ${about}` : ""}`;
    };
    sections.push(
      `## LIVE CONNECTED YOUTUBE CHANNEL (${yt.profile?.title || yt.handle})\n` +
        `Subscribers: ${yt.profile?.subscriberText ?? "?"} | Total Videos: ${yt.profile?.videoCountText ?? "?"} | Channel: ${yt.channelUrl}\n` +
        (videos.length
          ? `\nMost Recent Uploads (newest first; older uploads are not included):\n${videos.slice(0, 8).map(fmtYt).join("\n")}\n`
          : "") +
        (yt.error
          ? `\nThe channel IS connected, but YouTube could not be read just now (${yt.error}). Say that; do not say it is disconnected.\n`
          : "")
    );
  }

  const status = (linked: boolean) => (linked ? "connected" : "not connected");
  return (
    "\n\n---\n# LIVE CONNECTED SOCIAL ACCOUNTS (VERIFIED REAL DATA - USE THIS DIRECTLY)\n" +
    "Connection status right now. It replaces anything said earlier in this conversation about what is connected or visible:\n" +
    `- YouTube: ${status(ytLinked)}\n- Instagram: ${status(Boolean(instagram.accessToken))}\n- TikTok: ${status(Boolean(tiktok.accessToken))}\n` +
    "If a connected account has no data below, it could not be read this time; it is not disconnected.\n\n" +
    sections.join("\n\n")
  );
}

export interface ActiveChatTurn {
  cardId: string;
  role: AgentRole;
  startedAt: string;
}

const g = globalThis as unknown as {
  __nextdraftActiveChats?: Record<string, ActiveChatTurn>;
};
if (!g.__nextdraftActiveChats) {
  g.__nextdraftActiveChats = {};
}

export function getActiveChats(): Record<string, ActiveChatTurn> {
  // Clean up any stale entries older than 5 minutes
  const cutoff = Date.now() - 5 * 60 * 1000;
  for (const [k, v] of Object.entries(g.__nextdraftActiveChats!)) {
    if (new Date(v.startedAt).getTime() < cutoff) {
      delete g.__nextdraftActiveChats![k];
    }
  }
  return { ...g.__nextdraftActiveChats! };
}

/** Projects whose title the creator used. Every distinctive word has to be there, so a shared word isn't a match. */
export function projectsNamed(prompt: string, cards: ContentCard[]): ContentCard[] {
  const said = new Set(terms(prompt));
  const plain = prompt.toLowerCase();
  return cards
    .filter((card) => {
      const title = terms(card.title);
      return card.title.trim().length > 3 &&
        (plain.includes(card.title.trim().toLowerCase()) || title.length >= 2 && title.every((word) => said.has(word)));
    })
    .slice(0, 2);
}

function describeProject(card: ContentCard, job: VideoJob | undefined, prompt: string, budget: number, excerpted: string[]): string {
  const fit = (label: string, text: string, share: number) => {
    const result = fitText(text, Math.floor(budget * share), prompt);
    if (result.cut) excerpted.push(label);
    return `${label}:\n${result.text}\n`;
  };
  const video = job
    ? `\n### CURRENT VIDEO EDIT IN THIS PROJECT (CUTTER JOB ${job.id}, v${job.version})\n` +
      `Status: ${job.status} | Duration: ${job.outputDurationSec ?? "?"}s | Output: ${job.outputVideoPath || "rendering..."}\n` +
      `Attached Footage: ${(job.footagePaths || []).map((p) => p.replace(/\/+$/, "").split("/").pop()).join(", ") || "none"}\n` +
      fit("Edit Brief", job.prompt, 0.12) +
      (job.revisions?.length ? fit("Changes requested so far", job.revisions.map((r) => `v${r.version}: ${r.request}`).join("\n"), 0.12) : "") +
      (job.summary ? fit("Cutter's Summary of What Was Edited", job.summary, 0.12) : "") +
      `Answer questions about this edit using the stored status and summary above. The app handles render requests separately. Do not launch a render or claim that you started, restarted, or verified a revision in this chat turn. If the request is unclear, ask which change they want applied to the current cut.\n`
    : "";
  return (
    (card.strategyBrief ? fit("What this project is for, agreed in the general conversation", card.strategyBrief.text, 0.12) : "") +
    video +
    (card.researchNotes ? fit("Saved Research", card.researchNotes, 0.2) : "") +
    (card.script ? fit("Confirmed Script", card.script, 0.4) : "")
  );
}

export async function runAgentTurn(
  userPrompt: string,
  routedTo: AgentRole,
  activeCardId?: string,
  files: ChatFile[] = [],
  strategyMode = false
): Promise<{
  userMessage: ChatMessage;
  replyMessage: ChatMessage;
  routedTo: AgentRole;
  createdCardId?: string;
  createdLeadId?: string;
}> {
  const db = readDb();
  const now = new Date().toISOString();

  const userMessage: ChatMessage = {
    id: makeId("msg"),
    cardId: activeCardId,
    sender: "user",
    content: userPrompt,
    ...(files.length ? { attachments: { files } } : {}),
    createdAt: now,
  };
  db.messages.push(userMessage);
  writeDb(db);

  const trackingKey = activeCardId || "__global__";
  g.__nextdraftActiveChats![trackingKey] = {
    cardId: trackingKey,
    role: routedTo,
    startedAt: new Date().toISOString(),
  };

  try {
    const started = Date.now();
    const freshDb = readDb();
    const { provider, model } = freshDb.settings.roleModels[routedTo];
    const budget = contextBudget(provider);
    const general = activeCardId === STRATEGY_THREAD;
    const activeCard = activeCardId
      ? freshDb.cards.find((c) => c.id === activeCardId)
      : undefined;

    const projectHistory = freshDb.messages.filter(
      m => m.cardId === activeCardId && m.id !== userMessage.id
    );
    const strategy = strategyMode || general || (routedTo === "chief" || routedTo === "researcher" || routedTo === "scriptwriter")
      && isStrategyTurn(userPrompt, projectHistory);

    const creatorName = freshDb.settings.profile?.creatorName?.trim() || "Creator";
    const studioName = freshDb.settings.profile?.studioName?.trim() || "Creator Studio";

    // Only the creator can bring a project into the general conversation, by naming it.
    const named = general ? projectsNamed(userPrompt, freshDb.cards) : [];
    const projectBudget = Math.floor(budget.prompt * 0.2 / Math.max(1, named.length));
    const excerpted: string[] = [];
    const describe = (card: ContentCard) =>
      describeProject(card, freshDb.videoJobs.find((j) => j.cardId === card.id), userPrompt, projectBudget, excerpted);
    const projectContext = activeCard
      ? `\n\n---\n# CURRENT PROJECT: ${activeCard.title}\n${describe(activeCard)}`
      : named.map((card) => `\n\n---\n# PROJECT ${creatorName.toUpperCase()} NAMED: ${card.title}\n${describe(card)}`).join("");

    const wantsPipeline = /\b(other projects|projects|pipeline|studio overview)\b/i.test(userPrompt);
    const otherProjects = general || wantsPipeline
      ? freshDb.cards
          .filter((c) => c.id !== activeCardId)
          .slice(0, general ? 15 : 8)
          .map((c) => `- ${c.title} (${c.renderedVideoPath ? "rough cut ready" : c.script?.trim() ? "script confirmed" : c.stage})`)
      : [];
    const studioPipelineContext = otherProjects.length
      ? `\n\n---\n# ${general ? "PROJECTS" : "OTHER ACTIVE PROJECTS"} IN ${studioName.toUpperCase()}\n${otherProjects.join("\n")}\n` +
        (general ? "Titles only. If one matters here, ask about it by name rather than guessing what is in it.\n" : "")
      : "";

    const recentAsk = projectHistory.filter((m) => m.sender === "user").slice(-2).map((m) => m.content.slice(0, 300));
    const memories = selectMemories(freshDb.memories ?? [], {
      threadId: activeCardId,
      role: routedTo,
      query: [userPrompt, ...recentAsk].join(" "),
      budget: Math.min(2500, Math.floor(budget.prompt * 0.12)),
      alsoProjects: named.map((card) => card.id),
    });

    let liveDataContext = "";
    if (routedTo === "researcher" || OUTSIDE_RESEARCH.test(userPrompt)) {
      liveDataContext = await fetchFreshYouTubeResearch(userPrompt);
    }

    const turnFiles = activeCardId
      ? filesForTurn({
          cardId: activeCardId,
          prompt: userPrompt,
          attached: files,
          history: projectHistory,
          provider,
        })
      : { context: "", imagePaths: [] as string[], documents: undefined };

    // If the user pasted a YouTube / IG / TikTok URL directly in chat, auto-inspect it visually + audibly + transcript!
    const imagePaths: string[] = [...turnFiles.imagePaths];
    let inspectedVideoContext = "";
    const pastedUrls = extractVideoUrlsFromText(userPrompt);
    const firstResearchUrl = /\b(visually|visual|frame by frame|shot by shot)\b/i.test(userPrompt)
      ? extractVideoUrlsFromText(liveDataContext)[0]
      : undefined;
    const inspectionUrl = pastedUrls[0] || firstResearchUrl;
    if (inspectionUrl) {
      const inspected = await inspectVideoUrl(inspectionUrl);
      if (inspected) {
        inspectedVideoContext = inspected.promptBlock;
        imagePaths.push(...inspected.imagePaths);
      }
    }

    const socialContext = await buildLiveSocialContext(
      userPrompt,
      projectHistory.filter((m) => m.sender === "user").map((m) => m.content)
    );

    // The part that stays the same between turns goes first, so a provider can cache it.
    const stableSystem =
      readPersona(routedTo) +
      (routedTo === "chief" || strategy ? strategyGuidance : "") +
      honestyGuidance +
      buildScopedBrainContext(routedTo);
    const live = liveDataContext + inspectedVideoContext + socialContext;
    const today = `\n\nToday is ${new Date().toISOString().slice(0, 10)}. You are talking with ${creatorName}.` +
      (general ? " This is your ongoing general conversation. It belongs to no project, and nothing is produced from here." : "");
    const sections: Record<string, number> = {
      instructions: estimateTokens(stableSystem + today),
      memory: estimateTokens(memories.context),
      project: estimateTokens(projectContext + studioPipelineContext),
      live: estimateTokens(live),
      files: estimateTokens(turnFiles.context + (turnFiles.documents ?? "")),
      message: estimateTokens(userPrompt),
    };
    const spent = Object.values(sections).reduce((a, b) => a + b, 0);
    const summary = freshDb.summaries?.find((s) => s.threadId === activeCardId);
    const history = selectHistory(projectHistory, {
      prompt: userPrompt,
      creator: creatorName,
      budget: Math.max(1000, Math.min(budget.history, budget.prompt - spent)),
      summary,
    });
    sections.conversation = history.turns.reduce((sum, t) => sum + estimateTokens(t.content), 0);
    sections.earlier = estimateTokens(history.earlier);

    const systemPrompt = stableSystem + today + memories.context + projectContext + studioPipelineContext +
      history.earlier + live + turnFiles.context;

    let llmResult;
    try {
      llmResult = await callLlm({
        agent: routedTo,
        strategy,
        systemPrompt,
        stableSystem,
        history: history.turns,
        userPrompt,
        imagePaths: imagePaths.length > 0 ? imagePaths : undefined,
        documents: turnFiles.documents,
        hasAttachedFiles: Boolean(turnFiles.documents || turnFiles.imagePaths.length),
      });
    } catch (err) {
      const errDb = readDb();
      const reason = scrubSecretsFromText(
        err instanceof Error ? err.message : "Agent request failed",
        errDb.settings
      );
      errDb.messages.push({
        id: makeId("msg"),
        cardId: activeCardId,
        sender: routedTo,
        content: `⚠️ Couldn't finish that turn (${reason}). Send a quick follow-up to retry.`,
        createdAt: new Date().toISOString(),
      });
      writeDb(errDb);
      throw new Error(reason);
    }

    // Keep chat replies strictly conversational - do NOT blindly overwrite
    // confirmed Script, Research, or create Outreach leads until the user
    // explicitly confirms them in the UI.
    const createdCardId: string | undefined = activeCardId;
    const createdLeadId: string | undefined = undefined;

    const replyMessage: ChatMessage = {
      id: makeId("msg"),
      cardId: createdCardId,
      sender: routedTo,
      content: llmResult.text,
      model: `${llmResult.provider}/${llmResult.model}`,
      costUsd: llmResult.costUsd,
      tokensIn: llmResult.tokensIn,
      tokensOut: llmResult.tokensOut,
      cachedTokens: llmResult.cachedTokens,
      context: {
        provider: llmResult.provider,
        model,
        ...(llmResult.answeredBy ? { answeredBy: llmResult.answeredBy } : {}),
        ...(llmResult.effort ? { effort: llmResult.effort } : {}),
        window: budget.window,
        budget: budget.prompt,
        sections,
        history: history.stats,
        memories: {
          used: memories.used.map((n) => n.id),
          otherScopes: memories.otherScopes,
          noRoom: memories.noRoom,
        },
        summaryPoints: history.summaryPoints,
        excerpted,
        ...(llmResult.stoppedEarly ? { stoppedEarly: true } : {}),
        ms: Date.now() - started,
      } satisfies TurnDiagnostics,
      createdAt: new Date().toISOString(),
    };

    const updatedDb = readDb();
    updatedDb.messages.push(replyMessage);
    writeDb(updatedDb);
    // Not awaited: the reply is ready, and the summary is for later turns.
    if (activeCardId) void refreshSummary(activeCardId, history.older);

    return {
      userMessage,
      replyMessage,
      routedTo,
      createdCardId,
      createdLeadId,
    };
  } finally {
    delete g.__nextdraftActiveChats![trackingKey];
  }
}
