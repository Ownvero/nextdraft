import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { NextRequest, NextResponse } from "next/server";
import { readDb, writeDb } from "@/lib/store";
import { ensureMediaDirs, probeVideo, RAW_DIR } from "@/lib/video-engine";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    ensureMediaDirs();
    const { searchParams } = new URL(req.url);
    const contentType = req.headers.get("content-type") || "";

    let outPath = "";
    let cardId = "";

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file");
      cardId = String(formData.get("cardId") || "").trim();

      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: "Video file is required" },
          { status: 400 }
        );
      }

      const safeFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const prefix = cardId
        ? `${cardId.replace(/[^a-zA-Z0-9_-]/g, "")}-`
        : "";
      outPath = path.join(RAW_DIR, `${prefix}${Date.now()}-${safeFileName}`);

      const webStream = file.stream() as unknown as WebReadableStream<Uint8Array>;
      await pipeline(Readable.fromWeb(webStream), fs.createWriteStream(outPath));
    } else {
      // Raw binary stream upload for very large files (300MB - 5GB+)
      const rawName = searchParams.get("filename") || "video.mp4";
      cardId = (searchParams.get("cardId") || "").trim();
      const safeFileName = rawName.replace(/[^a-zA-Z0-9._-]/g, "_");
      const prefix = cardId
        ? `${cardId.replace(/[^a-zA-Z0-9_-]/g, "")}-`
        : "";
      outPath = path.join(RAW_DIR, `${prefix}${Date.now()}-${safeFileName}`);

      if (!req.body) {
        return NextResponse.json(
          { error: "Empty request body" },
          { status: 400 }
        );
      }
      const webStream = req.body as unknown as WebReadableStream<Uint8Array>;
      await pipeline(Readable.fromWeb(webStream), fs.createWriteStream(outPath));
    }

    const meta = await probeVideo(outPath);

    let updatedCard = null;
    if (cardId) {
      const db = readDb();
      const idx = db.cards.findIndex((c) => c.id === cardId);
      if (idx !== -1) {
        db.cards[idx] = {
          ...db.cards[idx],
          footagePath: outPath,
          videoMeta: meta,
          stage:
            db.cards[idx].stage === "idea" ||
            db.cards[idx].stage === "scripting"
              ? "editing"
              : db.cards[idx].stage,
          updatedAt: new Date().toISOString(),
        };
        writeDb(db);
        updatedCard = db.cards[idx];
      }
    }

    return NextResponse.json({
      filePath: outPath,
      videoMeta: meta,
      card: updatedCard,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upload failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
