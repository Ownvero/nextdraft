import path from "node:path";
import { callLlm } from "./llm";
import {
  makeId,
  readBrainFiles,
  readDb,
  readPersona,
  writeDb,
} from "./store";
import { fetchFreshYouTubeResearch } from "./youtube-research";
import { fetchLiveInstagramData } from "./instagram";
import { fetchLiveTikTokData } from "./tiktok";
import { describePostizForAgents, getPostizSnapshot } from "./postiz";
import {
  extractVideoUrlsFromText,
  inspectVideoUrl,
} from "./video-inspector";
import type { AgentRole, ChatMessage } from "./types";

function detectTargetRole(prompt: string, explicitRole?: AgentRole): AgentRole {
  if (explicitRole && explicitRole !== "chief") return explicitRole;
  const lower = prompt.toLowerCase();
  if (/\b(@outreach|sponsor|sponsorship|brand deal|brand deals|outreach|pitch)\b/.test(lower)) {
    return "outreach";
  }
  if (/\b(@script|script|scripts|hook|hooks|caption|captions|write a video)\b/.test(lower)) {
    return "scriptwriter";
  }
  if (/\b(@editor|@cutter|premiere|ffmpeg|rough cut|b-roll|edit this video|edit my video)\b/.test(lower)) {
    return "editor";
  }
  if (/\b(@research|@scout|research|trend|trends|competitor|competitors|outlier|outliers)\b/.test(lower)) {
    return "researcher";
  }
  return "chief";
}

function buildScopedBrainContext(role: AgentRole): string {
  const brainFiles = readBrainFiles();
  // Always include permanent Creator Brain memory.md plus role-specific docs
  const relevantNames: Record<AgentRole, string[]> = {
    chief: ["memory", "voice", "audience", "sponsorships"],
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
    selected.map((f) => `## ${f.filename}\n${f.content}`).join("\n\n")
  );
}

async function buildLiveSocialContext(userPrompt: string): Promise<string> {
  const lower = userPrompt.toLowerCase();
  const wantsSocial =
    /\b(tiktok|instagram|ig|reel|reels|follower|followers|post|posts|posted|video|videos|analytics|views|stats|my account|my channel|first|oldest|earliest|latest|best performing|top post|history)\b/.test(
      lower
    );
  if (!wantsSocial) return "";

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

  const postizSection = describePostizForAgents(await getPostizSnapshot());
  if (postizSection) sections.push(postizSection);

  if (sections.length === 0) return "";
  return (
    "\n\n---\n# LIVE CONNECTED SOCIAL ACCOUNTS (VERIFIED REAL DATA - USE THIS DIRECTLY)\n" +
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

export async function runAgentTurn(
  userPrompt: string,
  explicitRole?: AgentRole,
  activeCardId?: string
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
    createdAt: now,
  };
  db.messages.push(userMessage);
  writeDb(db);

  const routedTo = detectTargetRole(userPrompt, explicitRole);
  const trackingKey = activeCardId || "__global__";
  g.__nextdraftActiveChats![trackingKey] = {
    cardId: trackingKey,
    role: routedTo,
    startedAt: new Date().toISOString(),
  };

  try {
    const persona = readPersona(routedTo);
    const brainContext = buildScopedBrainContext(routedTo);
    const todayStr = new Date().toISOString().slice(0, 10);

    // Include active project's confirmed script/research + recent conversation history
    const freshDb = readDb();
    const activeCard = activeCardId
      ? freshDb.cards.find((c) => c.id === activeCardId)
      : undefined;

    // Recent conversation turns inside THIS project (excluding the brand-new message just pushed)
    const projectHistory = activeCardId
      ? freshDb.messages
          .filter((m) => m.cardId === activeCardId && m.id !== userMessage.id)
          .slice(-16)
      : [];

    const creatorName = freshDb.settings.profile?.creatorName?.trim() || "Creator";
    const studioName = freshDb.settings.profile?.studioName?.trim() || "Creator Studio";

    const historyContext =
      projectHistory.length > 0
        ? "\n\n---\n# CONVERSATION HISTORY IN THIS PROJECT (READ FOR CONTINUITY)\n" +
          projectHistory
            .map((m) => {
              const who = m.sender === "user" ? creatorName : m.sender.toUpperCase();
              const body = m.content.replace(/\s+/g, " ").trim().slice(0, 700);
              return `[${who}]: ${body}`;
            })
            .join("\n")
        : "";

    const otherProjects = freshDb.cards
      .filter((c) => c.id !== activeCardId)
      .slice(0, 8)
      .map(
        (c) =>
          `- ${c.title} (${
            c.renderedVideoPath
              ? "rough cut ready"
              : c.script?.trim()
              ? "script confirmed"
              : c.stage
          })`
      );

    const studioPipelineContext =
      otherProjects.length > 0
        ? `\n\n---\n# OTHER ACTIVE PROJECTS IN ${studioName.toUpperCase()}\n${otherProjects.join("\n")}`
        : "";

    const projectJob = activeCardId
      ? freshDb.videoJobs.find((j) => j.cardId === activeCardId)
      : undefined;

    const videoEditContext = projectJob
      ? `\n\n### CURRENT VIDEO EDIT IN THIS PROJECT (CUTTER JOB ${projectJob.id}, v${projectJob.version})\n` +
        `Status: ${projectJob.status} | Duration: ${projectJob.outputDurationSec ?? "?"}s | Output: ${projectJob.outputVideoPath || "rendering..."}\n` +
        `Attached Footage: ${(projectJob.footagePaths || [])
          .map((p) => p.replace(/\/+$/, "").split("/").pop())
          .join(", ") || "none"}\n` +
        `Edit Brief: ${projectJob.prompt.slice(0, 600)}\n` +
        (projectJob.summary
          ? `Cutter's Summary of What Was Edited:\n${projectJob.summary.slice(0, 1200)}\n`
          : "") +
        `IMPORTANT: When ${creatorName} discusses "the edit", "the video", "the title", or "subtitles" here, they are talking about THIS video edit above - do NOT mix it up with an unrelated script. Also note: chatting with Director does NOT automatically re-render the video file; if they want Cutter to apply edits to the MP4, remind them to use the Revise box under the video (or say "revise the edit: ...").\n`
      : "";

    const projectContext = activeCard
      ? `\n\n---\n# CURRENT PROJECT: ${activeCard.title}\n` +
        videoEditContext +
        (activeCard.researchNotes
          ? `Saved Research:\n${activeCard.researchNotes.slice(0, 1400)}\n`
          : "") +
        (activeCard.script
          ? `Confirmed Script:\n${activeCard.script.slice(0, 1400)}\n`
          : "")
      : "";

    let liveDataContext = "";
    const wantsOutsideResearch =
      routedTo === "researcher" ||
      /\b(research|similar videos|find videos|outliers|competitor|trending|viral|performed really well|done good|done well|other creators?)\b/i.test(
        userPrompt
      );
    if (wantsOutsideResearch) {
      liveDataContext = await fetchFreshYouTubeResearch(userPrompt);
      if (liveDataContext) {
        liveDataContext +=
          `\n\n[OPTIONAL VISUAL INSPECTION TOOL]: If ${creatorName} asks to visually/audibly break down why a winning video worked, inspect AT MOST 1 top URL by running: python3 "${path.join(process.cwd(), "scripts", "inspect_video.py")}" "<URL>", Read its 2 resulting JPEG files, then immediately write your complete response. Never loop over multiple videos.`;
      }
    }

    // If the user pasted a YouTube / IG / TikTok URL directly in chat, auto-inspect it visually + audibly + transcript!
    const imagePaths: string[] = [];
    let inspectedVideoContext = "";
    const pastedUrls = extractVideoUrlsFromText(userPrompt);
    if (pastedUrls.length > 0) {
      const inspected = await inspectVideoUrl(pastedUrls[0]);
      if (inspected) {
        inspectedVideoContext = inspected.promptBlock;
        imagePaths.push(...inspected.imagePaths);
      }
    }

    const socialContext = await buildLiveSocialContext(userPrompt);

    const systemPrompt = `Current Date: ${todayStr}\n\n${persona}${brainContext}${projectContext}${studioPipelineContext}${historyContext}${liveDataContext}${inspectedVideoContext}${socialContext}`;

    let llmResult;
    try {
      llmResult = await callLlm({
        agent: routedTo,
        systemPrompt,
        userPrompt,
        imagePaths: imagePaths.length > 0 ? imagePaths : undefined,
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : "Agent request failed";
      const errDb = readDb();
      errDb.messages.push({
        id: makeId("msg"),
        cardId: activeCardId,
        sender: routedTo,
        content: `⚠️ Couldn't finish that turn (${reason}). Send a quick follow-up to retry.`,
        createdAt: new Date().toISOString(),
      });
      writeDb(errDb);
      throw err;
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
      createdAt: new Date().toISOString(),
    };

    const updatedDb = readDb();
    updatedDb.messages.push(replyMessage);
    writeDb(updatedDb);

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
