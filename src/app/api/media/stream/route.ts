import { matchesReview } from "@/lib/video-review";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { readDb } from "@/lib/store";
import { EXPORTS_DIR, MEDIA_ROOT, RENDERS_DIR } from "@/lib/video-engine";
import { UnsafePathError, getMediaKind, isInside, resolveSafeFile } from "@/lib/safe-paths";

export const dynamic = "force-dynamic";

const ALLOWED_HOME_MEDIA_EXTS = new Set([
  ".mp4",
  ".mov",
  ".m4v",
  ".webm",
  ".mkv",
]);

function realOrNull(p: string | undefined): string | null {
  if (!p) return null;
  try {
    return fs.realpathSync(p);
  } catch {
    return null;
  }
}

// `resolved` is already a validated real path (see resolveSafeFile).
function isAllowedPath(resolved: string): boolean {
  const kind = getMediaKind(resolved);
  const mediaRoot = realOrNull(MEDIA_ROOT);
  const dataRoot = realOrNull(path.dirname(MEDIA_ROOT));
  const inStudioMedia = mediaRoot && dataRoot && mediaRoot === path.join(dataRoot, "media") &&
    isInside(resolved, mediaRoot);

  // Only the application render and export directories supply downloadable
  // text artifacts. Editable card paths do not confer access to text files.
  if (kind === "project" || kind === "subtitle") {
    return Boolean(inStudioMedia && fs.statSync(resolved).nlink === 1 &&
      [RENDERS_DIR, EXPORTS_DIR].some((dir) =>
        realOrNull(dir) === path.join(mediaRoot, path.basename(dir)) && isInside(resolved, dir)));
  }
  if (inStudioMedia) return true;

  // Local video files the user picked from their home folder (Desktop, Movies, Downloads...).
  const ext = path.extname(resolved).toLowerCase();
  if (isInside(resolved, os.homedir()) && ALLOWED_HOME_MEDIA_EXTS.has(ext)) {
    return true;
  }

  // Match external sources and results against links of the correct type.
  const db = readDb();
  const matches = (file: string | undefined) => realOrNull(file) === resolved;
  if (kind === "video" && db.cards.some((c) => matches(c.footagePath) || matches(c.renderedVideoPath))) return true;
  return db.videoJobs.some((j) => j.footagePaths.some(matches) ||
    (kind === "video" && (matches(j.referencePath) || matches(j.outputVideoPath))));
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

  let resolved: string;
  try {
    resolved = resolveSafeFile(rawPath, ["video", "audio", "image", "subtitle", "project"]);
  } catch (err) {
    const status = err instanceof UnsafePathError ? err.status : 400;
    return NextResponse.json({ error: (err as Error).message }, { status });
  }
  if (!isAllowedPath(resolved) && (download || !matchesReview(resolved, searchParams.get("review")))) {
    return NextResponse.json({ error: "Access denied for path" }, { status: 403 });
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
    if (!Number.isFinite(start) || start < 0 || start >= fileSize) {
      return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${fileSize}` } });
    }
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
    headers["Content-Disposition"] = `attachment; filename="${fileName.replace(/"/g, "")}"`;
  }
  return new NextResponse(buffer, { status: 200, headers });
}
