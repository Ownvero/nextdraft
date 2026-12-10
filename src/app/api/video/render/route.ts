import { NextRequest, NextResponse } from "next/server";
import { readDb, writeDb } from "@/lib/store";
import { renderEditedVideo } from "@/lib/video-engine";
import { UnsafePathError, resolveSafeFile } from "@/lib/safe-paths";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      cardId?: string;
      inputPath?: string;
      trimSilences?: boolean;
      silenceDb?: number;
      minSilenceSec?: number;
      paddingSec?: number;
      aspectMode?: "original" | "vertical-crop" | "vertical-blur";
      burnCaptions?: boolean;
      captionStyle?: "bold-yellow" | "creator-indigo" | "clean-white";
    };

    const db = readDb();
    const card = body.cardId
      ? db.cards.find((c) => c.id === body.cardId)
      : undefined;

    const rawInput = (body.inputPath || card?.footagePath || "").trim();
    if (!rawInput) {
      return NextResponse.json(
        { error: "Upload a video or provide a local Mac file path first." },
        { status: 400 }
      );
    }
    let inputPath: string;
    try {
      inputPath = resolveSafeFile(rawInput, ["video"]);
    } catch (err) {
      if (err instanceof UnsafePathError) return NextResponse.json({ error: err.message }, { status: err.status });
      throw err;
    }

    const cardId = card?.id || `clip-${Date.now()}`;
    const title = card?.title || "Studio Video";

    const result = await renderEditedVideo({
      cardId,
      title,
      inputPath,
      scriptFallback: card?.script || "",
      trimSilences: body.trimSilences ?? true,
      silenceDb: body.silenceDb ?? -32,
      minSilenceSec: body.minSilenceSec ?? 0.35,
      paddingSec: body.paddingSec ?? 0.08,
      aspectMode: body.aspectMode ?? "original",
      burnCaptions: body.burnCaptions ?? true,
      captionStyle: body.captionStyle ?? "bold-yellow",
    });

    let updatedCard = card ?? null;
    if (card) {
      const freshDb = readDb();
      const idx = freshDb.cards.findIndex((c) => c.id === card.id);
      if (idx !== -1) {
        freshDb.cards[idx] = {
          ...freshDb.cards[idx],
          footagePath: inputPath,
          renderedVideoPath: result.renderedVideoPath,
          srtPath: result.srtPath,
          premiereXmlPath: result.premiereXmlPath,
          transcript: result.transcript || freshDb.cards[idx].transcript,
          videoMeta: result.videoMeta,
          lastRenderStats: result.stats,
          stage: "ready",
          updatedAt: new Date().toISOString(),
        };
        writeDb(freshDb);
        updatedCard = freshDb.cards[idx];
      }
    }

    return NextResponse.json({
      ...result,
      card: updatedCard,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Render failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
