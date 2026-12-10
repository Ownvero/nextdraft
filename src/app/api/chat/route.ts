import { NextRequest, NextResponse } from "next/server";
import { runAgentTurn } from "@/lib/agents";
import { readDb, writeDb } from "@/lib/store";
import {
  retryAutonomousVideoJob,
  reviseAutonomousVideoJob,
  startAutonomousVideoJob,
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

    const hasExplicitVideoAttachments = Boolean(
      (body.attachments?.footagePaths && body.attachments.footagePaths.length > 0) ||
        body.attachments?.referencePath ||
        body.attachments?.referenceUrl
    );

    const db = readDb();
    // Look for the latest job in THIS project first
    const projectJob = body.cardId
      ? db.videoJobs.find((j) => j.cardId === body.cardId)
      : db.videoJobs[0];

    const wantsVideoRetry =
      /^(?:can you\s+)?(?:please\s+)?(?:retry|restart)\s+(?:it|(?:the|this)\s+(?:edit|video|render))\b/i.test(prompt);
    if (body.cardId && projectJob && wantsVideoRetry && !hasExplicitVideoAttachments) {
      const result = await retryAutonomousVideoJob(projectJob.id);
      return NextResponse.json({ routedTo: "editor", videoJob: result.job });
    }

    const looksLikeQuestionOnly =
      /^(wait|why|what|how|do you|did you|can you explain|is the|are we)\b/i.test(
        prompt
      ) ||
      (prompt.endsWith("?") &&
        !/\b(revise|re-edit|redo|remake|re-render|render again)\b/i.test(prompt));

    const hasExplicitRevisionCommand =
      /\b(revise|re-edit|redo the (?:video|edit|cut)|remake the (?:video|edit|cut)|re-render|render (?:v\d+|again|the edit)|update the (?:video|edit|cut|captions?|subtitles?|title)|fix the (?:captions?|subtitles?|audio|cuts?|edit)|change the (?:style|captions?|subtitles?|title|music) (?:in|on|of) the (?:video|edit)|apply (?:that|this|those) to the (?:video|edit))\b/i.test(
        prompt
      );

    const looksLikeVideoRevision =
      Boolean(projectJob) &&
      projectJob!.status !== "running" &&
      !hasExplicitVideoAttachments &&
      !looksLikeQuestionOnly &&
      hasExplicitRevisionCommand;

    if (looksLikeVideoRevision && projectJob) {
      const job = reviseAutonomousVideoJob(projectJob.id, prompt, {
        referenceUrl: resolvedRefUrl,
        postToChat: true,
      });
      return NextResponse.json({
        routedTo: "editor",
        videoJob: job,
      });
    }

    const wantsAutonomousVideoBuild =
      hasExplicitVideoAttachments ||
      (body.role === "editor" &&
        /\b(edit|render|create|make|replicate|clone|animate|intro|reel|short|video|hyperframes)\b/i.test(
          prompt
        ));

    if (wantsAutonomousVideoBuild) {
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

    const result = await runAgentTurn(prompt, body.role, body.cardId);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Agent run failed";
    return NextResponse.json({ error: message }, { status: 500 });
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
