import { NextRequest, NextResponse } from "next/server";
import { readDb, writeDb } from "@/lib/store";
import {
  cancelAutonomousVideoJob,
  reviseAutonomousVideoJob,
  startAutonomousVideoJob,
} from "@/lib/video-jobs";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = readDb();
  return NextResponse.json({ videoJobs: db.videoJobs });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: "create" | "revise" | "cancel";
      jobId?: string;
      prompt?: string;
      footagePaths?: string[];
      referencePath?: string;
      referenceUrl?: string;
      cardId?: string;
      postToChat?: boolean;
    };

    const action = body.action || "create";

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
        referencePath: body.referencePath,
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

    const res = await startAutonomousVideoJob({
      prompt: body.prompt.trim(),
      footagePaths: body.footagePaths,
      referencePath: body.referencePath,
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
