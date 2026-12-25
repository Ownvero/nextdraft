import { NextRequest, NextResponse } from "next/server";
import { runAgentTurn } from "@/lib/agents";
import {
  AttachmentError,
  canSeeImages,
  deleteProjectAttachments,
  imagePath,
  resolveAttachments,
} from "@/lib/attachments";
import { FILES_ONLY_PROMPT } from "@/lib/attachment-types";
import { routeProjectChat } from "@/lib/chat-routing";
import { redactVideoJob } from "@/lib/redact";
import { resolveSafeFile, UnsafePathError } from "@/lib/safe-paths";
import { scrubCurrentSecrets } from "@/lib/server-redact";
import { readDb, writeDb } from "@/lib/store";
import { STRATEGY_THREAD } from "@/lib/threads";
import {
  retryAutonomousVideoJob,
  reviseAutonomousVideoJob,
  startAutonomousVideoJob,
  VideoJobBusyError,
} from "@/lib/video-jobs";
import type { AgentRole } from "@/lib/types";

const CHAT_ROLES = new Set<AgentRole>(["chief", "editor", "researcher", "scriptwriter", "outreach"]);

function extractSocialVideoUrl(text: string): string | undefined {
  const match = text.match(
    /https?:\/\/(?:www\.)?(?:instagram\.com\/(?:reel|p|tv)\/[^\s)]+|(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)[^\s)]+|tiktok\.com\/[^\s)]+)/i
  );
  return match ? match[0] : undefined;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      prompt?: string;
      strategyMode?: boolean;
      role?: AgentRole;
      cardId?: string;
      attachments?: {
        footagePaths?: string[];
        referencePath?: string;
        referenceUrl?: string;
        files?: unknown;
      };
    };
    const files = resolveAttachments(body.cardId, body.attachments?.files);
    const prompt = (typeof body.prompt === "string" && body.prompt.trim()) ||
      (files.length ? FILES_ONLY_PROMPT : "");
    if (!prompt) {
      return NextResponse.json({ error: "Prompt is required" }, { status: 400 });
    }
    if (body.role !== undefined && !CHAT_ROLES.has(body.role)) {
      return NextResponse.json({ error: "Unknown chat agent" }, { status: 400 });
    }

    const db = readDb();
    const general = body.cardId === STRATEGY_THREAD;
    if (body.cardId !== undefined && !general && !db.cards.some((card) => card.id === body.cardId)) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
    const inlineUrl = extractSocialVideoUrl(prompt);
    const resolvedRefUrl = body.attachments?.referenceUrl || inlineUrl;

    const projectJob = body.cardId
      ? db.videoJobs.find((j) => j.cardId === body.cardId)
      : undefined;
    const strategyMode = general || body.strategyMode === true;
    if (general && (body.attachments?.footagePaths?.length || body.attachments?.referenceUrl || body.attachments?.referencePath)) {
      return NextResponse.json({error: "Footage belongs to a project. Start one from this conversation, then attach it there."}, {status: 400});
    }
    if (strategyMode && (body.attachments?.footagePaths?.length || body.attachments?.referenceUrl || body.attachments?.referencePath)) {
      return NextResponse.json({error: "Switch to Director to send footage or an editing reference."}, {status: 400});
    }
    const intent = routeProjectChat({
      strategyMode,
      general,
      prompt,
      role: body.role,
      hasProjectVideo: Boolean(projectJob),
      hasFootage: Boolean(body.attachments?.footagePaths?.length),
      hasReference: Boolean(body.attachments?.referencePath || body.attachments?.referenceUrl),
      hasFiles: files.length > 0,
    });

    if (files.length && intent.action !== "chat") {
      if (intent.action !== "create" || files.some((f) => f.kind === "document")) {
        throw new AttachmentError(
          "Cutter can't read attached files yet. Send them to Director on their own first, then attach the footage with your edit notes."
        );
      }
    }
    if (intent.action === "chat" && files.some((f) => f.kind === "image") &&
        !canSeeImages(db.settings.roleModels[intent.role].provider)) {
      throw new AttachmentError(
        "The AI engine chosen for this agent can't look at images in Nextdraft. In Models, switch it to Claude, ChatGPT or Antigravity (the signed-in apps, not an API key), or remove the image."
      );
    }

    if (intent.action === "retry" && projectJob) {
      const result = await retryAutonomousVideoJob(projectJob.id, body.cardId);
      return NextResponse.json({ routedTo: "editor", videoJob: redactVideoJob(result.job, db.settings) });
    }

    if (intent.action === "revise" && projectJob) {
      const job = reviseAutonomousVideoJob(projectJob.id, prompt, {
        expectedCardId: body.cardId,
        referenceUrl: resolvedRefUrl,
        referencePath: body.attachments?.referencePath
          ? resolveSafeFile(body.attachments.referencePath, ["video"])
          : undefined,
        postToChat: true,
        handoffFromDirector: intent.handoffFromDirector,
      });
      return NextResponse.json({ routedTo: "editor", videoJob: redactVideoJob(job, db.settings) });
    }

    if (intent.action === "create") {
      const jobRes = await startAutonomousVideoJob({
        prompt,
        footagePaths: files.length && body.cardId
          ? [...(body.attachments?.footagePaths ?? []), ...files.map((f) => imagePath(body.cardId!, f.id)!)]
          : body.attachments?.footagePaths,
        referencePath: body.attachments?.referencePath,
        referenceUrl: resolvedRefUrl,
        cardId: body.cardId,
        postToChat: true,
      });
      return NextResponse.json({
        routedTo: "editor",
        videoJob: redactVideoJob(jobRes.job, db.settings),
        userMessage: jobRes.userMessage,
        replyMessage: jobRes.replyMessage,
      });
    }

    const result = strategyMode
      ? await runAgentTurn(prompt, intent.role, body.cardId, files, true)
      : await runAgentTurn(prompt, intent.role, body.cardId, files);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Agent run failed";
    const status = err instanceof VideoJobBusyError ? 409
      : err instanceof UnsafePathError || err instanceof AttachmentError ? err.status : 500;
    return NextResponse.json({ error: scrubCurrentSecrets(message) }, { status });
  }
}

export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const cardId = searchParams.get("cardId");
  // Without a conversation to clear, this once wiped every project's history.
  if (!cardId) return NextResponse.json({ error: "Choose which conversation to clear." }, { status: 400 });
  const db = readDb();
  db.messages = db.messages.filter((m) => m.cardId !== cardId);
  db.summaries = db.summaries?.filter((s) => s.threadId !== cardId);
  writeDb(db);
  deleteProjectAttachments(cardId);
  return NextResponse.json({ ok: true });
}
