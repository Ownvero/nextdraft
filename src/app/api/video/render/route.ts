import { isExportResolution } from "@/lib/export-resolution";
import { NextRequest, NextResponse } from "next/server";
import { scrubCurrentSecrets } from "@/lib/server-redact";
import { readDb, updateDb } from "@/lib/store";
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
      exportResolution?: unknown;
      aspectMode?: "original" | "vertical-crop" | "vertical-blur";
      burnCaptions?: boolean;
      captionStyle?: "bold-yellow" | "creator-indigo" | "clean-white";
    };

    const { exportResolution } = body;
    if (exportResolution !== undefined && !isExportResolution(exportResolution)) {
      return NextResponse.json({ error: "Choose a supported export resolution." }, { status: 400 });
    }

    const db = readDb();
    const card = body.cardId
      ? db.cards.find((c) => c.id === body.cardId)
      : undefined;
    if (body.cardId !== undefined && !card) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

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
      exportResolution,
      aspectMode: body.aspectMode ?? "original",
      burnCaptions: body.burnCaptions ?? true,
      captionStyle: body.captionStyle ?? "bold-yellow",
    });

    const updatedCard = card ? updateDb((current) => {
      const nextCard = current.cards.find((candidate) => candidate.id === card.id);
      if (!nextCard || nextCard.footagePath !== card.footagePath ||
          nextCard.renderedVideoPath !== card.renderedVideoPath) return;
      nextCard.footagePath = inputPath;
      nextCard.renderedVideoPath = result.renderedVideoPath;
      nextCard.srtPath = result.srtPath;
      nextCard.premiereXmlPath = result.premiereXmlPath;
      nextCard.transcript = result.transcript || nextCard.transcript;
      nextCard.videoMeta = result.videoMeta;
      nextCard.lastRenderStats = result.stats;
      nextCard.stage = "ready";
      nextCard.updatedAt = new Date().toISOString();
      return nextCard;
    }) : null;
    if (card && !updatedCard) {
      return NextResponse.json({ error: "The project or its media changed during rendering. Reopen the project to render its latest footage." }, { status: 409 });
    }

    return NextResponse.json({
      ...result,
      card: updatedCard,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Render failed";
    return NextResponse.json({ error: scrubCurrentSecrets(message) }, { status: 500 });
  }
}
