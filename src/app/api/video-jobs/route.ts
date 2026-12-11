import { isExportResolution } from "@/lib/export-resolution";
import { NextRequest, NextResponse } from "next/server";
import { redactVideoJob } from "@/lib/redact";
import { scrubCurrentSecrets } from "@/lib/server-redact";
import { readDb, writeDb } from "@/lib/store";
import {
  cancelAutonomousVideoJob,
  recoverInterruptedVideoJobs,
  retryAutonomousVideoJob,
  reviseAutonomousVideoJob,
  startAutonomousVideoJob,
  VideoJobBusyError,
} from "@/lib/video-jobs";
import { UnsafePathError, resolveSafeFile, resolveSafeFootage } from "@/lib/safe-paths";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = recoverInterruptedVideoJobs();
  return NextResponse.json({ videoJobs: db.videoJobs.map((job) => redactVideoJob(job, db.settings)) });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: "create" | "revise" | "cancel" | "retry";
      jobId?: string;
      prompt?: string;
      footagePaths?: string[];
      referencePath?: string;
      referenceUrl?: string;
      cardId?: string;
      postToChat?: boolean;
      exportResolution?: unknown;
    };

    const { exportResolution } = body;
    if (exportResolution !== undefined && !isExportResolution(exportResolution)) {
      return NextResponse.json({ error: "Choose a supported export resolution." }, { status: 400 });
    }

    const action = body.action || "create";
    const db = readDb();
    if (body.cardId !== undefined && !db.cards.some((card) => card.id === body.cardId)) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
    if (body.cardId && body.jobId && !db.videoJobs.some((job) => job.id === body.jobId && job.cardId === body.cardId)) {
      return NextResponse.json({ error: "Video job not found for this project" }, { status: 404 });
    }

    if (action === "retry") {
      if (!body.jobId) {
        return NextResponse.json({ error: "jobId required" }, { status: 400 });
      }
      const result = await retryAutonomousVideoJob(body.jobId, body.cardId);
      return NextResponse.json({ ...result, job: redactVideoJob(result.job, db.settings) });
    }

    if (action === "cancel") {
      if (!body.jobId) {
        return NextResponse.json({ error: "jobId required" }, { status: 400 });
      }
      cancelAutonomousVideoJob(body.jobId);
      return NextResponse.json({ ok: true });
    }

    if (action === "revise") {
      if (!body.jobId || !body.prompt?.trim()) {
        return NextResponse.json(
          { error: "jobId and revision prompt are required" },
          { status: 400 }
        );
      }
      const urlMatch = body.prompt.match(
        /https?:\/\/(?:www\.)?(?:instagram\.com\/(?:reel|p|tv)\/[^\s)]+|(?:youtube\.com\/(?:watch\?v=|shorts\/)|youtu\.be\/)[^\s)]+|tiktok\.com\/[^\s)]+)/i
      );
      const job = reviseAutonomousVideoJob(body.jobId, body.prompt.trim(), {
        expectedCardId: body.cardId,
        exportResolution,
        referenceUrl: body.referenceUrl || urlMatch?.[0],
        referencePath: body.referencePath ? resolveSafeFile(body.referencePath, ["video"]) : undefined,
        postToChat: body.postToChat,
      });
      return NextResponse.json({ job: redactVideoJob(job, db.settings) });
    }

    if (!body.prompt?.trim()) {
      return NextResponse.json(
        { error: "Tell the Video Editor Agent what you want to create or edit." },
        { status: 400 }
      );
    }

    let footagePaths: string[] | undefined;
    let referencePath: string | undefined;
    try {
      footagePaths = Array.isArray(body.footagePaths)
        ? body.footagePaths.slice(0, 50).map((p: unknown) => resolveSafeFootage(p))
        : undefined;
      referencePath = body.referencePath ? resolveSafeFile(body.referencePath, ["video"]) : undefined;
    } catch (err) {
      if (err instanceof UnsafePathError) return NextResponse.json({ error: err.message }, { status: err.status });
      throw err;
    }

    const res = await startAutonomousVideoJob({
      prompt: body.prompt.trim(),
      exportResolution,
      footagePaths,
      referencePath,
      referenceUrl: body.referenceUrl,
      cardId: body.cardId,
      postToChat: body.postToChat ?? true,
    });

    return NextResponse.json({ ...res, job: redactVideoJob(res.job, db.settings) });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Video job failed";
    const status = err instanceof VideoJobBusyError ? 409
      : err instanceof UnsafePathError ? err.status : 500;
    return NextResponse.json({ error: scrubCurrentSecrets(message) }, { status });
  }
}

export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }
  cancelAutonomousVideoJob(id);
  const db = readDb();
  db.videoJobs = db.videoJobs.filter((j) => j.id !== id);
  writeDb(db);
  return NextResponse.json({ ok: true });
}
