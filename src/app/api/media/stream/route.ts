import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { readDb } from "@/lib/store";
import { MEDIA_ROOT } from "@/lib/video-engine";

export const dynamic = "force-dynamic";

const ALLOWED_HOME_MEDIA_EXTS = new Set([
  ".mp4",
  ".mov",
  ".m4v",
  ".webm",
  ".mkv",
]);

function isAllowedPath(targetPath: string): boolean {
  const resolved = path.resolve(targetPath);
  const mediaResolved = path.resolve(MEDIA_ROOT);
  if (resolved.startsWith(mediaResolved + path.sep)) return true;

  // Allow streaming local video files picked by the user from their home folder (Desktop, Movies, Downloads, etc.)
  const homeResolved = path.resolve(os.homedir());
  const ext = path.extname(resolved).toLowerCase();
  if (
    resolved.startsWith(homeResolved + path.sep) &&
    ALLOWED_HOME_MEDIA_EXTS.has(ext)
  ) {
    return true;
  }

  // Also allow paths explicitly linked on a card or video job in the local DB
  const db = readDb();
  const allowedByCard = db.cards.some(
    (c) =>
      (c.footagePath && path.resolve(c.footagePath) === resolved) ||
      (c.renderedVideoPath && path.resolve(c.renderedVideoPath) === resolved) ||
      (c.srtPath && path.resolve(c.srtPath) === resolved) ||
      (c.premiereXmlPath && path.resolve(c.premiereXmlPath) === resolved)
  );
  if (allowedByCard) return true;

  return db.videoJobs.some(
    (j) =>
      (j.outputVideoPath && path.resolve(j.outputVideoPath) === resolved) ||
      (j.referencePath && path.resolve(j.referencePath) === resolved) ||
      j.footagePaths.some((p) => path.resolve(p) === resolved)
  );
}

function getContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".mp4") return "video/mp4";
  if (ext === ".mov") return "video/quicktime";
  if (ext === ".webm") return "video/webm";
  if (ext === ".xml" || ext === ".fcpxml" || ext === ".kdenlive") {
    return "application/xml; charset=utf-8";
  }
  if (ext === ".json") return "application/json; charset=utf-8";
  if (ext === ".srt") return "text/plain; charset=utf-8";
  return "application/octet-stream";
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const rawPath = searchParams.get("path");
  const download = searchParams.get("download") === "1";

  if (!rawPath) {
    return NextResponse.json({ error: "path parameter required" }, { status: 400 });
  }

  const resolved = path.resolve(rawPath);
  if (!isAllowedPath(resolved)) {
    return NextResponse.json({ error: "Access denied for path" }, { status: 403 });
  }
  if (!fs.existsSync(resolved)) {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }

  const stat = fs.statSync(resolved);
  const fileSize = stat.size;
  const contentType = getContentType(resolved);
  const customName = searchParams.get("filename")?.replace(/[^a-zA-Z0-9._-]/g, "");
  const fileName = customName || path.basename(resolved);
  const range = req.headers.get("range");

  if (range && !download) {
    const parts = range.replace(/bytes=/, "").split("-");
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : Math.min(start + 4 * 1024 * 1024, fileSize - 1);
    const clampedEnd = Math.min(end, fileSize - 1);
    const chunkSize = clampedEnd - start + 1;

    const stream = fs.createReadStream(resolved, { start, end: clampedEnd });
    const webStream = new ReadableStream({
      start(controller) {
        stream.on("data", (chunk) => controller.enqueue(chunk));
        stream.on("end", () => controller.close());
        stream.on("error", (err) => controller.error(err));
      },
      cancel() {
        stream.destroy();
      },
    });

    return new NextResponse(webStream, {
      status: 206,
      headers: {
        "Content-Range": `bytes ${start}-${clampedEnd}/${fileSize}`,
        "Accept-Ranges": "bytes",
        "Content-Length": String(chunkSize),
        "Content-Type": contentType,
      },
    });
  }

  const buffer = fs.readFileSync(resolved);
  const headers: Record<string, string> = {
    "Content-Length": String(fileSize),
    "Content-Type": contentType,
    "Accept-Ranges": "bytes",
  };
  if (download) {
    headers["Content-Disposition"] = `attachment; filename="${fileName}"`;
  }
  return new NextResponse(buffer, { status: 200, headers });
}
