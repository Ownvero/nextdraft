import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Every file path that reaches an API route is untrusted until it passes here.
// Rules: absolute path, realpath (no symlink escapes), regular non-empty file,
// an allowed extension, and a file signature that matches the claimed type.

export type MediaKind = "video" | "audio" | "image" | "subtitle" | "project";

const EXT_KIND: Record<string, MediaKind> = {
  ".mp4": "video",
  ".m4v": "video",
  ".mov": "video",
  ".mkv": "video",
  ".webm": "video",
  ".mp3": "audio",
  ".m4a": "audio",
  ".aac": "audio",
  ".wav": "audio",
  ".png": "image",
  ".jpg": "image",
  ".jpeg": "image",
  ".webp": "image",
  ".srt": "subtitle",
  ".vtt": "subtitle",
  ".xml": "project",
  ".fcpxml": "project",
  ".json": "project",
};

export function getMediaKind(file: string): MediaKind | undefined {
  return EXT_KIND[path.extname(file).toLowerCase()];
}

export class UnsafePathError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "UnsafePathError";
    this.status = status;
  }
}

function readHead(file: string, bytes = 16): Buffer {
  const fd = fs.openSync(file, "r");
  try {
    const buf = Buffer.alloc(bytes);
    const n = fs.readSync(fd, buf, 0, bytes, 0);
    return buf.subarray(0, n);
  } finally {
    fs.closeSync(fd);
  }
}

function signatureMatches(kind: MediaKind, ext: string, head: Buffer): boolean {
  const ascii = head.toString("latin1");
  switch (kind) {
    case "video":
      if (ext === ".mkv" || ext === ".webm") return head.readUInt32BE(0) === 0x1a45dfa3;
      return ascii.slice(4, 8) === "ftyp" || ["moov", "mdat", "wide", "free"].includes(ascii.slice(4, 8));
    case "audio":
      if (ext === ".wav") return ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WAVE";
      if (ext === ".m4a") return ascii.slice(4, 8) === "ftyp";
      // MP3/AAC: ID3 tag or an MPEG frame sync.
      return ascii.startsWith("ID3") || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0);
    case "image":
      if (ext === ".png") return head.readUInt32BE(0) === 0x89504e47;
      if (ext === ".webp") return ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP";
      return head[0] === 0xff && head[1] === 0xd8;
    case "subtitle":
    case "project":
      // Text formats: reject anything containing NUL bytes in the first chunk.
      return !head.includes(0);
  }
}

/**
 * Resolve and validate a media/project file. Returns the real path.
 * `kinds` limits which file types the caller accepts.
 */
export function resolveSafeFile(rawPath: unknown, kinds: MediaKind[]): string {
  if (typeof rawPath !== "string" || !rawPath.trim()) {
    throw new UnsafePathError("A file path is required.");
  }
  const trimmed = rawPath.trim();
  if (!path.isAbsolute(trimmed) || trimmed.includes("\0")) {
    throw new UnsafePathError("File paths must be absolute.");
  }
  let real: string;
  try {
    real = fs.realpathSync(trimmed);
  } catch {
    throw new UnsafePathError("File not found.", 404);
  }
  const ext = path.extname(real).toLowerCase();
  const kind = getMediaKind(real);
  if (!kind || !kinds.includes(kind)) {
    throw new UnsafePathError(`Unsupported file type "${ext || "none"}".`);
  }
  const stat = fs.statSync(real);
  if (!stat.isFile()) throw new UnsafePathError("Not a regular file.");
  if (stat.size === 0) throw new UnsafePathError("File is empty.");
  if (!signatureMatches(kind, ext, readHead(real))) {
    throw new UnsafePathError(`File contents do not look like a ${kind} file.`);
  }
  return real;
}

/** True when `child` (a real path) is inside `root` (resolved to its real path). */
export function isInside(child: string, root: string): boolean {
  let realRoot: string;
  try {
    realRoot = fs.realpathSync(root);
  } catch {
    return false;
  }
  const rel = path.relative(realRoot, child);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

// App and credential stores inside the home folder.
const PRIVATE_HOME_DIRS = new Set(["Library", "AppData"]);

/**
 * External or secondary drives: /Volumes on macOS, /media, /mnt and
 * /run/media on Linux, any drive other than the system drive on Windows.
 */
export function isExternalDrive(real: string, home: string, platform: NodeJS.Platform = process.platform): boolean {
  if (platform === "win32") {
    const root = path.win32.parse(real).root.toLowerCase();
    const systemRoot = path.win32.parse(home).root.toLowerCase();
    return /^[a-z]:\\$/.test(root) && root !== systemRoot;
  }
  const mounts = platform === "darwin" ? ["/Volumes"] : ["/media", "/mnt", "/run/media"];
  return mounts.some((mount) => real.startsWith(mount + "/"));
}

/** A footage folder the user picked: real directory inside their home, not a hidden or Library folder. */
export function resolveSafeDirectory(rawPath: unknown): string {
  if (typeof rawPath !== "string" || !path.isAbsolute(rawPath.trim())) {
    throw new UnsafePathError("Folder paths must be absolute.");
  }
  let real: string;
  try {
    real = fs.realpathSync(rawPath.trim());
  } catch {
    throw new UnsafePathError("Folder not found.", 404);
  }
  if (!fs.statSync(real).isDirectory()) throw new UnsafePathError("Not a folder.");
  const home = fs.realpathSync(os.homedir());
  const rel = path.relative(home, real);
  const inHome = rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
  if (!inHome && !isExternalDrive(real, home)) {
    throw new UnsafePathError("Footage folders must be inside your home folder or an external drive.");
  }
  if (inHome && rel.split(path.sep).some((seg) => seg.startsWith(".") || PRIVATE_HOME_DIRS.has(seg))) {
    throw new UnsafePathError("Hidden and app-data folders (Library, AppData) can't be used as footage folders.");
  }
  return real;
}

/** A footage entry: a validated media file or a safe folder. */
export function resolveSafeFootage(rawPath: unknown): string {
  let isDir = false;
  try {
    const p = typeof rawPath === "string" ? fs.realpathSync(rawPath.trim()) : "";
    isDir = Boolean(p) && fs.statSync(p).isDirectory();
  } catch {
    // Missing: resolveSafeFile reports it precisely.
  }
  return isDir ? resolveSafeDirectory(rawPath) : resolveSafeFile(rawPath, ["video", "audio", "image"]);
}
