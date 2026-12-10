import { NextRequest, NextResponse } from "next/server";
import { readDb, writeDb } from "@/lib/store";
import {
  cancelAutonomousVideoJob,
  recoverInterruptedVideoJobs,
  retryAutonomousVideoJob,
  reviseAutonomousVideoJob,
  startAutonomousVideoJob,
} from "@/lib/video-jobs";
import { UnsafePathError, resolveSafeFile, resolveSafeFootage } from "@/lib/safe-paths";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = recoverInterruptedVideoJobs();
  return NextResponse.json({ videoJobs: db.videoJobs });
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
    };

    const action = body.action || "create";

    if (action === "retry") {
      if (!body.jobId) {
        return NextResponse.json({ error: "jobId required" }, { status: 400 });
      }
      return NextResponse.json(await retryAutonomousVideoJob(body.jobId));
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
        referenceUrl: body.referenceUrl || urlMatch?.[0],
        referencePath: body.referencePath ? resolveSafeFile(body.referencePath, ["video"]) : undefined,
        postToChat: body.postToChat,
      });
      return NextResponse.json({ job });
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
      footagePaths,
      referencePath,
      referenceUrl: body.referenceUrl,
      cardId: body.cardId,
      postToChat: body.postToChat ?? true,
    });

    return NextResponse.json(res);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Video job failed";
    return NextResponse.json({ error: message }, { status: 500 });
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
