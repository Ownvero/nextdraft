import { NextRequest, NextResponse } from "next/server";
import { runAgentTurn } from "@/lib/agents";
import { routeProjectChat } from "@/lib/chat-routing";
import { resolveSafeFile, UnsafePathError } from "@/lib/safe-paths";
import { readDb, writeDb } from "@/lib/store";
import {
  recoverInterruptedVideoJobs,
  retryAutonomousVideoJob,
  reviseAutonomousVideoJob,
  startAutonomousVideoJob,
  VideoJobBusyError,
} from "@/lib/video-jobs";
import type { AgentRole } from "@/lib/types";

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
      role?: AgentRole;
      cardId?: string;
      attachments?: {
        footagePaths?: string[];
        referencePath?: string;
        referenceUrl?: string;
      };
    };
    const prompt = body.prompt?.trim();
    if (!prompt) {
      return NextResponse.json({ error: "Prompt is required" }, { status: 400 });
    }

    const inlineUrl = extractSocialVideoUrl(prompt);
    const resolvedRefUrl = body.attachments?.referenceUrl || inlineUrl;

    const projectJob = body.cardId
      ? recoverInterruptedVideoJobs().videoJobs.find((j) => j.cardId === body.cardId)
      : undefined;
    const intent = routeProjectChat({
      prompt,
      role: body.role,
      hasProjectVideo: Boolean(projectJob),
      hasFootage: Boolean(body.attachments?.footagePaths?.length),
      hasReference: Boolean(body.attachments?.referencePath || body.attachments?.referenceUrl),
    });

    if (intent.action === "retry" && projectJob) {
      const result = await retryAutonomousVideoJob(projectJob.id);
      return NextResponse.json({ routedTo: "editor", videoJob: result.job });
    }

    if (intent.action === "revise" && projectJob) {
      const job = reviseAutonomousVideoJob(projectJob.id, prompt, {
        referenceUrl: resolvedRefUrl,
        referencePath: body.attachments?.referencePath
          ? resolveSafeFile(body.attachments.referencePath, ["video"])
          : undefined,
        postToChat: true,
        handoffFromDirector: true,
      });
      return NextResponse.json({ routedTo: "editor", videoJob: job });
    }

    if (intent.action === "create") {
      const jobRes = await startAutonomousVideoJob({
        prompt,
        footagePaths: body.attachments?.footagePaths,
        referencePath: body.attachments?.referencePath,
        referenceUrl: resolvedRefUrl,
        cardId: body.cardId,
        postToChat: true,
      });
      return NextResponse.json({
        routedTo: "editor",
        videoJob: jobRes.job,
        userMessage: jobRes.userMessage,
        replyMessage: jobRes.replyMessage,
      });
    }

    const result = await runAgentTurn(prompt, intent.role, body.cardId);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Agent run failed";
    const status = err instanceof VideoJobBusyError ? 409
      : err instanceof UnsafePathError ? err.status : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const cardId = searchParams.get("cardId");
  const db = readDb();
  if (cardId) {
    db.messages = db.messages.filter((m) => m.cardId !== cardId);
  } else {
    db.messages = db.messages.slice(0, 1);
  }
  writeDb(db);
  return NextResponse.json({ ok: true });
}
