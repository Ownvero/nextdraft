import { NextRequest, NextResponse } from "next/server";
import { readDb, writeDb } from "@/lib/store";
import { detectSpeechSegments, probeVideo } from "@/lib/video-engine";
import { UnsafePathError, resolveSafeFile } from "@/lib/safe-paths";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      filePath?: string;
      cardId?: string;
      silenceDb?: number;
      minSilenceSec?: number;
      paddingSec?: number;
    };

    let filePath: string;
    try {
      filePath = resolveSafeFile(body.filePath, ["video", "audio"]);
    } catch (err) {
      if (err instanceof UnsafePathError) return NextResponse.json({ error: err.message }, { status: err.status });
      throw err;
    }

    const meta = await probeVideo(filePath);
    const segments = await detectSpeechSegments(filePath, meta, {
      silenceDb: body.silenceDb ?? -32,
      minSilenceSec: body.minSilenceSec ?? 0.35,
      paddingSec: body.paddingSec ?? 0.08,
    });

    const keptDuration = segments.reduce((sum, s) => sum + (s.end - s.start), 0);
    const estimatedRemoved = Math.max(0, Number((meta.duration - keptDuration).toFixed(2)));

    if (body.cardId) {
      const db = readDb();
      const idx = db.cards.findIndex((c) => c.id === body.cardId);
      if (idx !== -1) {
        db.cards[idx] = {
          ...db.cards[idx],
          footagePath: filePath,
          videoMeta: meta,
          updatedAt: new Date().toISOString(),
        };
        writeDb(db);
      }
    }

    return NextResponse.json({
      videoMeta: meta,
      segments,
      estimatedRemoved,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Probe failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
