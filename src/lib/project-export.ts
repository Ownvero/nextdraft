import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { callLlm } from "./llm";
import { isInside, resolveSafeFile, type MediaKind } from "./safe-paths";
import type { SpeechSegment, VideoMeta } from "./types";
import { EXPORTS_DIR, MEDIA_ROOT, RENDERS_DIR, ensureMediaDirs, probeVideo } from "./video-engine";
import { childEnv, execTool } from "./platform";
import { briefMarkdown, briefMarkers, type EditingBrief } from "./editing-brief";

const EXEC_ENV = childEnv({}, { inherit: true });

/** "bangon" is the first Swift app's project folder. "filmcraft" is for the FilmCraft-based app, which imports timelines. */
export type ProjectExportFormat = "premiere" | "davinci" | "bangon" | "filmcraft";

export interface ExportClipInfo {
  filePath: string;
  name: string;
  meta: VideoMeta;
}

export interface OverlayLayer {
  filePath: string;
  label: string;
  startSec: number;
  durationSec: number;
  meta: VideoMeta;
}

export interface MusicLayer {
  filePath: string;
  label: string;
  startSec: number;
  durationSec: number;
  gainDb: number;
  fadeIn: number;
  fadeOut: number;
}

export interface TimedWord {
  text: string;
  start: number;
  end: number;
}

export interface ProjectExportResult {
  format: ProjectExportFormat;
  projectTitle: string;
  filePath: string;
  projectDir?: string;
  filename: string;
  downloadUrl: string;
  clipCount: number;
  cutCount: number;
  hasOverlayTrack: boolean;
  hasMusicTrack: boolean;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  transcriptUsed?: string;
}

const SUPPORTED_MEDIA_EXTS = new Set([
  ".mp4",
  ".mov",
  ".m4v",
  ".mkv",
  ".webm",
  ".mp3",
  ".wav",
  ".m4a",
]);

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function slugifyTitle(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "studio-edit"
  );
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

function toPosixFileUrl(filePath: string, withLocalhost: boolean): string {
  const normalized = path.resolve(filePath).replace(/\\/g, "/");
  const encoded = normalized
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return withLocalhost
    ? `file://localhost${encoded.startsWith("/") ? "" : "/"}${encoded}`
    : `file://${encoded.startsWith("/") ? "" : "/"}${encoded}`;
}

interface FrameRateSpec {
  fpsNum: number;
  fpsDen: number;
  timebase: number;
  ntsc: boolean;
  frameDurNum: number;
  frameDurDen: number;
  nominalFps: number;
}

export function resolveFrameRateSpec(fpsRaw: number): FrameRateSpec {
  const fps = Number.isFinite(fpsRaw) && fpsRaw > 0 ? fpsRaw : 30;
  // 30 is not 29.97. Treating them alike moves every cut, by 3.6 seconds an hour.
  const isNtsc = (rate: number) => Math.abs(fps - rate) < 0.08 && Math.abs(fps - rate) < Math.abs(fps - Math.ceil(rate));
  if (isNtsc(24000 / 1001)) {
    return {
      fpsNum: 24000,
      fpsDen: 1001,
      timebase: 24,
      ntsc: true,
      frameDurNum: 1001,
      frameDurDen: 24000,
      nominalFps: 24000 / 1001,
    };
  }
  if (isNtsc(30000 / 1001)) {
    return {
      fpsNum: 30000,
      fpsDen: 1001,
      timebase: 30,
      ntsc: true,
      frameDurNum: 1001,
      frameDurDen: 30000,
      nominalFps: 30000 / 1001,
    };
  }
  if (isNtsc(60000 / 1001)) {
    return {
      fpsNum: 60000,
      fpsDen: 1001,
      timebase: 60,
      ntsc: true,
      frameDurNum: 1001,
      frameDurDen: 60000,
      nominalFps: 60000 / 1001,
    };
  }
  const rounded = Math.max(1, Math.min(120, Math.round(fps)));
  return {
    fpsNum: rounded,
    fpsDen: 1,
    timebase: rounded,
    ntsc: false,
    frameDurNum: 1,
    frameDurDen: rounded,
    nominalFps: rounded,
  };
}

function framesToFcpxmlTime(frames: number, spec: FrameRateSpec): string {
  const f = Math.max(0, Math.round(frames));
  if (f === 0) return "0s";
  const num = f * spec.frameDurNum;
  const den = spec.frameDurDen;
  const d = gcd(num, den);
  return `${num / d}/${den / d}s`;
}

export function findBangOnProAppPath(): string | null {
  if (process.platform !== "darwin") return null;
  const candidates = [
    path.join(os.homedir(), "Applications", "Bang On Pro.app"),
    "/Applications/Bang On Pro.app",
    path.join(os.homedir(), "Applications", "BangOn Pro.app"),
    "/Applications/BangOn Pro.app",
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/**
 * Which Bang On Pro is this? The FilmCraft-based app says it opens .fcproj files.
 * The name survives in text and binary property lists alike, so no parser is needed.
 */
export function bangOnProKind(appPath: string | null): "filmcraft" | "legacy" | null {
  if (!appPath) return null;
  try {
    return fs.readFileSync(path.join(appPath, "Contents", "Info.plist"), "latin1").includes("fcproj") ? "filmcraft" : "legacy";
  } catch {
    return "legacy";
  }
}

export function isBangOnProInstalled(): boolean {
  return findBangOnProAppPath() !== null;
}

function findWhisperModelPath(): string | null {
  const home = os.homedir();
  const dirs = [
    path.join(home, ".cache", "hyperframes", "whisper", "models"),
    path.join(home, "Library", "Application Support", "BangOnEditor", "models"),
    path.join(home, ".cache", "whisper"),
  ];
  const preferredNames = [
    "ggml-small.en.bin",
    "ggml-base.en.bin",
    "ggml-tiny.en.bin",
    "ggml-medium.en.bin",
    "ggml-large-v3-turbo.bin",
  ];

  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const name of preferredNames) {
      const full = path.join(dir, name);
      if (fs.existsSync(full)) return full;
    }
    try {
      const anyBin = fs
        .readdirSync(dir)
        .find((f) => f.startsWith("ggml-") && f.endsWith(".bin"));
      if (anyBin) return path.join(dir, anyBin);
    } catch {}
  }
  return null;
}

function stripSrtOrVtt(raw: string): string {
  return raw
    .replace(/^WEBVTT.*$/gim, "")
    .replace(/^\d+\s*$/gm, "")
    .replace(
      /\d{1,2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{1,2}:\d{2}:\d{2}[,.]\d{3}.*$/gm,
      ""
    )
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Cutter can write its workspace. The export process must not follow those
// files outside it or read a special file under the server's privileges.
function readProjectText(file: string, directory: string): string {
  const realFile = fs.realpathSync(file);
  if (!isInside(realFile, directory)) throw new Error("Export metadata is outside its workspace.");
  const fd = fs.openSync(realFile, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16 * 1024 * 1024) {
      throw new Error("Invalid export metadata file.");
    }
    return fs.readFileSync(fd, "utf8");
  } finally {
    fs.closeSync(fd);
  }
}

function readTranscriptFromWorkDir(workDir?: string): string {
  if (!workDir || !fs.existsSync(workDir)) return "";
  const candidates: string[] = [];

  const walk = (dir: string, depth: number) => {
    if (depth > 3) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        walk(full, depth + 1);
      } else if (e.isFile()) {
        const lower = e.name.toLowerCase();
        if (lower.startsWith("ref_") || lower.startsWith("reference")) {
          continue;
        }
        if (
          lower.endsWith(".srt") ||
          lower.endsWith(".vtt") ||
          lower === "words.json" ||
          lower === "cut_words.json" ||
          (lower.includes("transcript") &&
            (lower.endsWith(".txt") || lower.endsWith(".json")))
        ) {
          candidates.push(full);
        }
      }
    }
  };
  walk(workDir, 0);

  candidates.sort((a, b) => {
    const score = (p: string) => {
      const n = path.basename(p).toLowerCase();
      if (n.includes("cut_seg")) return 0;
      if (n.includes("cut_word")) return 1;
      if (n.endsWith(".srt")) return 2;
      if (n.includes("transcript")) return 3;
      return 4;
    };
    return score(a) - score(b);
  });

  for (const file of candidates) {
    try {
      const raw = readProjectText(file, workDir);
      if (file.endsWith(".json")) {
        const parsed = JSON.parse(raw) as
          | {
              text?: string;
              words?: { text?: string; word?: string; w?: string }[];
            }
          | { text?: string; word?: string; w?: string }[];
        if (Array.isArray(parsed)) {
          const text = parsed
            .map((w) => w.text || w.word || w.w || "")
            .join(" ")
            .replace(/\s+/g, " ")
            .trim();
          if (text.length >= 12) return text.slice(0, 2000);
        } else if (parsed.text && parsed.text.trim().length >= 12) {
          return parsed.text.trim().slice(0, 2000);
        } else if (Array.isArray(parsed.words)) {
          const text = parsed.words
            .map((w) => w.text || w.word || w.w || "")
            .join(" ")
            .replace(/\s+/g, " ")
            .trim();
          if (text.length >= 12) return text.slice(0, 2000);
        }
      } else {
        const cleaned = stripSrtOrVtt(raw);
        if (cleaned.length >= 12) return cleaned.slice(0, 2000);
      }
    } catch {}
  }

  return "";
}

function parseSegmentsRaw(raw: unknown): SpeechSegment[] {
  if (!Array.isArray(raw)) return [];
  const segs: SpeechSegment[] = [];
  for (const item of raw) {
    if (Array.isArray(item) && item.length >= 2) {
      const s = Number(item[0]);
      const e = Number(item[1]);
      if (Number.isFinite(s) && Number.isFinite(e) && e > s + 0.04) {
        segs.push({ start: s, end: e });
      }
    } else if (item && typeof item === "object") {
      const obj = item as { start?: unknown; end?: unknown; in?: unknown; out?: unknown };
      const s = Number(obj.start ?? obj.in);
      const e = Number(obj.end ?? obj.out);
      if (Number.isFinite(s) && Number.isFinite(e) && e > s + 0.04) {
        segs.push({ start: s, end: e });
      }
    }
  }
  return segs;
}

function readSourceTimedWordsFromWorkDir(workDir?: string): TimedWord[] {
  if (!workDir || !fs.existsSync(workDir)) return [];
  const candidates = [
    path.join(workDir, "work", "words.json"),
    path.join(workDir, "words.json"),
    path.join(workDir, "work", "raw_tx.json"),
    path.join(workDir, "raw_tx.json"),
  ];

  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    try {
      const data = JSON.parse(readProjectText(file, workDir)) as {
        words?: { w?: string; text?: string; src?: number; start?: number; end?: number }[];
        transcription?: {
          offsets?: { from?: number; to?: number };
          text?: string;
        }[];
      };

      if (Array.isArray(data.words) && data.words.length > 0) {
        const out: TimedWord[] = [];
        for (let i = 0; i < data.words.length; i++) {
          const item = data.words[i];
          const text = (item.w || item.text || "").trim();
          const start = Number(item.src ?? item.start);
          if (!text || !Number.isFinite(start)) continue;
          const nextStart =
            i + 1 < data.words.length
              ? Number(data.words[i + 1].src ?? data.words[i + 1].start)
              : NaN;
          const explicitEnd = Number(item.end);
          const end = Number.isFinite(explicitEnd) && explicitEnd > start
            ? explicitEnd
            : Number.isFinite(nextStart) && nextStart > start && nextStart - start < 1.2
            ? Math.max(start + 0.06, nextStart - 0.01)
            : start + 0.28;
          out.push({ text, start, end });
        }
        if (out.length > 0) return out;
      }

      if (Array.isArray(data.transcription) && data.transcription.length > 0) {
        const out: TimedWord[] = [];
        for (const seg of data.transcription) {
          const text = (seg.text || "").trim();
          const fromMs = Number(seg.offsets?.from);
          const toMs = Number(seg.offsets?.to);
          if (!text || !Number.isFinite(fromMs) || !Number.isFinite(toMs)) continue;
          const fromSec = fromMs / 1000;
          const toSec = Math.max(fromSec + 0.05, toMs / 1000);
          const tokens = text.split(/\s+/).filter(Boolean);
          const step = (toSec - fromSec) / Math.max(1, tokens.length);
          tokens.forEach((tok, idx) => {
            out.push({
              text: tok,
              start: Number((fromSec + idx * step).toFixed(3)),
              end: Number((fromSec + (idx + 1) * step).toFixed(3)),
            });
          });
        }
        if (out.length > 0) return out;
      }
    } catch {}
  }

  return [];
}

interface DiscoveredCutterTimeline {
  rawVideoPath?: string;
  segments: SpeechSegment[];
  overlays: OverlayLayer[];
  music: MusicLayer[];
  words: TimedWord[];
}

interface ColorTags {
  colorSpace: string;
  colorTransfer: string;
  colorPrimaries: string;
  colorRange: string;
}

async function probeColorTags(filePath: string): Promise<ColorTags> {
  const fallback: ColorTags = {
    colorSpace: "bt709",
    colorTransfer: "bt709",
    colorPrimaries: "bt709",
    colorRange: "tv",
  };
  try {
    const { stdout } = await execTool(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=color_range,color_space,color_transfer,color_primaries",
        "-of",
        "json",
        filePath,
      ],
      { env: EXEC_ENV, timeout: 10_000 }
    );
    const parsed = JSON.parse(stdout) as {
      streams?: {
        color_range?: string;
        color_space?: string;
        color_transfer?: string;
        color_primaries?: string;
      }[];
    };
    const s = parsed.streams?.[0];
    if (!s) return fallback;
    return {
      colorSpace:
        s.color_space && s.color_space !== "unknown" ? s.color_space : "bt709",
      colorTransfer:
        s.color_transfer && s.color_transfer !== "unknown"
          ? s.color_transfer
          : "bt709",
      colorPrimaries:
        s.color_primaries && s.color_primaries !== "unknown"
          ? s.color_primaries
          : "bt709",
      colorRange:
        s.color_range && s.color_range !== "unknown" ? s.color_range : "tv",
    };
  } catch {
    return fallback;
  }
}

async function prepareSelfContainedOverlay(
  workDir: string,
  overlayPath: string,
  referenceVideoPath?: string
): Promise<string> {
  let workSub: string;
  try {
    workSub = fs.realpathSync(path.join(workDir, "work"));
    if (!isInside(workSub, workDir)) return overlayPath;
  } catch {
    return overlayPath;
  }
  const fcPath = path.join(workSub, "final.fc");
  const cutPath = path.join(workSub, "cut.mov");
  const maskPath = path.join(workSub, "mask.png");

  const targetColor = referenceVideoPath
    ? await probeColorTags(referenceVideoPath)
    : {
        colorSpace: "bt709",
        colorTransfer: "bt709",
        colorPrimaries: "bt709",
        colorRange: "tv",
      };

  const colorArgs = [
    "-colorspace",
    targetColor.colorSpace,
    "-color_primaries",
    targetColor.colorPrimaries,
    "-color_trc",
    targetColor.colorTransfer,
    "-color_range",
    targetColor.colorRange,
    "-movflags",
    "+write_colr",
  ];

  let fc = "";
  try {
    fc = readProjectText(fcPath, workSub);
  } catch {}

  const hasInset =
    fc.includes("alphamerge") &&
    fs.lstatSync(cutPath, { throwIfNoEntry: false })?.isFile() &&
    fs.lstatSync(maskPath, { throwIfNoEntry: false })?.isFile();
  const scaleMatch = hasInset
    ? fc.match(/scale=(\d+):(\d+),format=rgba\[ins\]/)
    : null;
  const ovMatch = hasInset
    ? fc.match(/\[insm\]overlay=(\d+):(\d+):enable='([^']+)'/)
    : null;

  const cachedPath = path.join(
    workSub,
    `overlay_nle_${targetColor.colorTransfer.replace(/[^a-z0-9]/gi, "")}.mov`
  );

  try {
    if (
      fs.lstatSync(cachedPath, { throwIfNoEntry: false })?.isFile() &&
      fs.statSync(cachedPath).size > 100_000 &&
      fs.statSync(cachedPath).mtimeMs >= fs.statSync(overlayPath).mtimeMs
    ) {
      return cachedPath;
    }
  } catch {}

  async function renderOverlay(args: string[], timeout: number): Promise<boolean> {
    // Replace the cache entry only after FFmpeg successfully writes a new file.
    const output = path.join(workSub, `overlay-nle-${crypto.randomUUID()}.mov`);
    try {
      await execTool("ffmpeg", ["-n", ...args, output], { env: EXEC_ENV, timeout });
      if (fs.statSync(output).size <= 100_000) return false;
      fs.renameSync(output, cachedPath);
      return true;
    } catch {
      return false;
    } finally {
      try { fs.rmSync(output, { force: true }); } catch {}
    }
  }

  // Case 1: Composite PiP inset into overlay + match color space tags
  if (scaleMatch && ovMatch && /^[a-z0-9_(),. +*/<>=!-]+$/i.test(ovMatch[3])) {
    const [, w, h] = scaleMatch;
    const [, x, y, enableExpr] = ovMatch;
    const filter = `[1:v]scale=${w}:${h},format=rgba[ins];[ins][2:v]alphamerge[insm];[0:v]format=rgba[ov];[ov][insm]overlay=${x}:${y}:enable='${enableExpr}':format=auto`;
    if (await renderOverlay([
      "-i", overlayPath, "-i", cutPath, "-i", maskPath,
      "-filter_complex", filter,
      "-c:v", "prores_ks", "-profile:v", "4444", "-pix_fmt", "yuva444p10le",
      ...colorArgs, "-an",
    ], 120_000)) return cachedPath;
  }

  // Case 2: No PiP inset, but overlay lacks matching color tags (prevents grey white-cards on HDR HLG footage)
  return await renderOverlay(["-i", overlayPath, "-c:v", "copy", ...colorArgs, "-an"], 30_000)
    ? cachedPath
    : overlayPath;
}

async function computeAudioEnvelopeDb(params: {
  audioSourcePath: string;
  durationSec: number;
  hopSec?: number;
}): Promise<number[] | null> {
  const hopSec = params.hopSec ?? 0.05;
  const sampleRate = 8000;
  try {
    const { stdout } = await execTool(
      "ffmpeg",
      [
        "-v",
        "error",
        "-i",
        params.audioSourcePath,
        "-vn",
        "-ac",
        "1",
        "-ar",
        String(sampleRate),
        "-f",
        "s16le",
        "pipe:1",
      ],
      {
        env: EXEC_ENV,
        encoding: "buffer" as unknown as BufferEncoding,
        maxBuffer: 64 * 1024 * 1024,
        timeout: 20_000,
      }
    );
    const buf = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout, "binary");
    const totalSamples = Math.floor(buf.length / 2);
    if (totalSamples < 100) return null;

    const samplesPerHop = Math.max(1, Math.round(sampleRate * hopSec));
    const numHops = Math.max(
      1,
      Math.ceil(
        Math.max(params.durationSec, totalSamples / sampleRate) / hopSec
      )
    );
    const envelope: number[] = new Array(numHops);

    for (let h = 0; h < numHops; h++) {
      const start = h * samplesPerHop;
      const end = Math.min(totalSamples, start + samplesPerHop);
      if (start >= end) {
        envelope[h] = -72;
        continue;
      }
      let sumSq = 0;
      for (let i = start; i < end; i++) {
        const s = buf.readInt16LE(i * 2) / 32768;
        sumSq += s * s;
      }
      const rms = Math.sqrt(sumSq / (end - start));
      const db = rms > 1e-6 ? 20 * Math.log10(rms) : -80;
      envelope[h] = Math.max(-80, Math.min(0, Number(db.toFixed(2))));
    }
    return envelope;
  } catch {
    return null;
  }
}

async function discoverCutterTimeline(params: {
  workDir?: string;
  primaryVideoPath: string;
  footagePaths: string[];
  fallbackDurationSec: number;
}): Promise<DiscoveredCutterTimeline> {
  const { workDir, footagePaths, fallbackDurationSec } = params;
  const result: DiscoveredCutterTimeline = {
    segments: [],
    overlays: [],
    music: [],
    words: readSourceTimedWordsFromWorkDir(workDir),
  };

  if (!workDir || !fs.existsSync(workDir)) return result;
  const workspace = path.resolve(workDir);

  const approvedMedia = [params.primaryVideoPath, ...footagePaths].flatMap((file) => {
    try {
      const real = fs.realpathSync(file);
      return [{ real, isDirectory: fs.statSync(real).isDirectory() }];
    } catch {
      return [];
    }
  });

  function resolveTimelineMedia(file: unknown, kinds: MediaKind[]): string | undefined {
    if (typeof file !== "string" || !path.isAbsolute(file)) return;
    try {
      const real = fs.realpathSync(file);
      if (!isInside(real, workspace) && !approvedMedia.some((entry) =>
        entry.real === real || (entry.isDirectory && isInside(real, entry.real)))) return;
      return resolveSafeFile(real, kinds);
    } catch {
      return;
    }
  }

  // 1. Explicit edit_manifest.json written by Cutter (preferred when present)
  const manifestCandidates = [
    path.join(workDir, "work", "edit_manifest.json"),
    path.join(workDir, "edit_manifest.json"),
  ];
  for (const mf of manifestCandidates) {
    if (!fs.existsSync(mf)) continue;
    try {
      const m = JSON.parse(readProjectText(mf, workspace)) as {
        rawVideoPath?: string;
        segments?: unknown;
        overlays?: {
          path?: string;
          label?: string;
          startSec?: number;
          durationSec?: number;
        }[];
        music?: {
          path?: string;
          label?: string;
          startSec?: number;
          durationSec?: number;
          gainDb?: number;
          fadeIn?: number;
          fadeOut?: number;
        }[];
      };

      result.rawVideoPath = resolveTimelineMedia(m.rawVideoPath, ["video"]);
      result.segments = parseSegmentsRaw(m.segments);

      for (const ov of m.overlays || []) {
        const file = resolveTimelineMedia(ov.path, ["video"]);
        if (!file) continue;
        try {
          const meta = await probeVideo(file);
          result.overlays.push({
            filePath: file,
            label: ov.label || path.parse(file).name,
            startSec: Math.max(0, Number(ov.startSec || 0)),
            durationSec: Number(ov.durationSec || meta.duration || fallbackDurationSec),
            meta,
          });
        } catch {}
      }

      for (const mu of m.music || []) {
        const file = resolveTimelineMedia(mu.path, ["audio"]);
        if (!file) continue;
        try {
          const meta = await probeVideo(file);
          const durationSec = Number(mu.durationSec || meta.duration || fallbackDurationSec);
          if (!Number.isFinite(durationSec) || durationSec <= 0) continue;
          result.music.push({
            filePath: file,
            label: mu.label || path.basename(file),
            startSec: Math.max(0, Number(mu.startSec || 0)),
            durationSec,
            gainDb: Number.isFinite(mu.gainDb) ? Number(mu.gainDb) : -16,
            fadeIn: Number.isFinite(mu.fadeIn) ? Number(mu.fadeIn) : 0.6,
            fadeOut: Number.isFinite(mu.fadeOut) ? Number(mu.fadeOut) : 1.5,
          });
        } catch {}
      }
      if (result.segments.length > 0 || result.overlays.length > 0 || result.music.length > 0) {
        return result;
      }
    } catch {}
  }

  // 2. Auto-discover Cutter's cut segments from segs.json / words.json / cut.fc
  const segCandidates = [
    path.join(workDir, "work", "segs.json"),
    path.join(workDir, "segs.json"),
    path.join(workDir, "work", "words.json"),
    path.join(workDir, "words.json"),
  ];
  for (const sf of segCandidates) {
    if (!fs.existsSync(sf)) continue;
    try {
      const parsed = JSON.parse(readProjectText(sf, workspace)) as
        | unknown[]
        | { segs?: unknown[]; segments?: unknown[] };
      const rawList = Array.isArray(parsed)
        ? parsed
        : parsed.segs || parsed.segments;
      const segs = parseSegmentsRaw(rawList);
      if (segs.length > 0) {
        result.segments = segs;
        break;
      }
    } catch {}
  }

  if (result.segments.length === 0) {
    const fcPath = path.join(workDir, "work", "cut.fc");
    if (fs.existsSync(fcPath)) {
      try {
        const fc = readProjectText(fcPath, workspace);
        const matches = Array.from(fc.matchAll(/\[0:v\]trim=([0-9.]+):([0-9.]+)/g));
        for (const m of matches) {
          const s = Number(m[1]);
          const e = Number(m[2]);
          if (Number.isFinite(s) && Number.isFinite(e) && e > s + 0.04) {
            result.segments.push({ start: s, end: e });
          }
        }
      } catch {}
    }
  }

  // Match raw source footage when segments exist
  if (result.segments.length > 0) {
    const maxSegEnd = Math.max(...result.segments.map((s) => s.end));
    for (const fp of footagePaths) {
      if (!fp || !fs.existsSync(fp)) continue;
      const resolved = path.resolve(fp);
      let stat: fs.Stats;
      try {
        stat = fs.statSync(resolved);
      } catch {
        continue;
      }
      if (!stat.isFile()) continue;
      try {
        const meta = await probeVideo(resolved);
        if (meta.width > 0 && meta.duration >= maxSegEnd - 1.5) {
          result.rawVideoPath = resolved;
          break;
        }
      } catch {}
    }
  }

  // 3. Auto-discover Cutter's transparent overlay movie (overlay.mov)
  const overlayCandidates = [
    path.join(workDir, "work", "overlay.mov"),
    path.join(workDir, "overlay.mov"),
  ];
  for (const candidate of overlayCandidates) {
    const ovPath = resolveTimelineMedia(candidate, ["video"]);
    if (!ovPath) continue;
    try {
      const resolvedOv = await prepareSelfContainedOverlay(
        workDir,
        ovPath,
        result.rawVideoPath || footagePaths[0]
      );
      const meta = await probeVideo(resolvedOv);
      if (meta.width > 0 && meta.duration > 0.1) {
        result.overlays.push({
          filePath: path.resolve(resolvedOv),
          label: "Motion Graphics & Captions",
          startSec: 0,
          durationSec: meta.duration,
          meta,
        });
        break;
      }
    } catch {}
  }

  // 4. Auto-discover background music track (prefer AVFoundation-native .mp3/.m4a/.wav)
  const musicDirs = [
    path.join(workDir, "work", "dl"),
    path.join(workDir, "dl"),
    path.join(workDir, "work", "music"),
  ];
  const nativeAudioExts = [".mp3", ".m4a", ".wav", ".aac"];
  for (const dir of musicDirs) {
    if (!fs.existsSync(dir)) continue;
    try {
      const entries = fs
        .readdirSync(dir)
        .filter((f) => !f.startsWith("."))
        .sort((a, b) => {
          const ia = nativeAudioExts.indexOf(path.extname(a).toLowerCase());
          const ib = nativeAudioExts.indexOf(path.extname(b).toLowerCase());
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        });
      for (const name of entries) {
        const ext = path.extname(name).toLowerCase();
        if (!nativeAudioExts.includes(ext)) continue;
        const full = resolveTimelineMedia(path.join(dir, name), ["audio"]);
        if (!full) continue;
        try {
          const meta = await probeVideo(full);
          if (meta.duration > 1) {
            result.music.push({
              filePath: path.resolve(full),
              label: name,
              startSec: 0,
              durationSec: meta.duration,
              gainDb: -16,
              fadeIn: 0.6,
              fadeOut: 1.5,
            });
            break;
          }
        } catch {}
      }
      if (result.music.length > 0) break;
    } catch {}
  }

  return result;
}

async function quickWhisperSnippet(videoPath: string): Promise<string> {
  const modelPath = findWhisperModelPath();
  if (!modelPath) return "";

  const tmpWav = path.join(
    os.tmpdir(),
    `nextdraft-title-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.wav`
  );

  try {
    await execTool(
      "ffmpeg",
      [
        "-y",
        "-i",
        videoPath,
        "-t",
        "15",
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "pcm_s16le",
        tmpWav,
      ],
      { env: EXEC_ENV, timeout: 15_000 }
    );

    const { stdout } = await execTool(
      "whisper-cli",
      ["-m", modelPath, "-f", tmpWav, "-nt", "-np", "-l", "en"],
      { env: EXEC_ENV, timeout: 45_000 }
    );

    const cleaned = stdout
      .replace(/\[[^\]]+\]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    return cleaned.slice(0, 1500);
  } catch {
    return "";
  } finally {
    try {
      if (fs.existsSync(tmpWav)) fs.unlinkSync(tmpWav);
    } catch {}
  }
}

function cleanScriptForSummary(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\*\*\[[^\]]+\]\*\*/g, " ")
    .replace(/\[[^\]]+\]/g, " ")
    .replace(/^#+\s*/gm, "")
    .replace(/[*_`>#]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function looksLikeRawPromptOrGeneric(title: string): boolean {
  const t = title.trim().toLowerCase();
  if (!t || t.length < 3) return true;
  if (/^(project|video|untitled|new project|clip|edit)\s*\d*$/i.test(t)) {
    return true;
  }
  if (t.length > 60) return true;
  if (
    /^(edit|cut|trim|make|add|remove|create|turn|put|can you|please|hey|yo|fix|export|give me|render)\b/i.test(
      t
    )
  ) {
    return true;
  }
  return false;
}

function sanitizeGeneratedTitle(raw: string): string {
  const line = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!line) return "";
  const cleaned = line
    .replace(/^(title|project|name|summary)\s*[:\-]\s*/i, "")
    .replace(/["'`“”‘’]/g, "")
    .replace(/[^\w\s&+-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = cleaned.split(" ").filter(Boolean).slice(0, 6);
  if (words.length === 0) return "";
  return words
    .map((w) =>
      w.length <= 2 && /^[A-Z0-9]+$/.test(w)
        ? w
        : w.charAt(0).toUpperCase() + w.slice(1)
    )
    .join(" ")
    .slice(0, 48)
    .trim();
}

function deterministicTitleFromText(text: string): string {
  const stripped = text
    .replace(
      /^(hey|yo|alright|okay|ok|so|well|listen|look|today|welcome back|guys|bro|right|basically|literally|um|uh|like)[,\s!?.]+/i,
      ""
    )
    .replace(
      /^(in this video|today i['’]?m going to|i['’]?m gonna|let me show you|i want to show you|so basically)[,\s]+/i,
      ""
    )
    .trim();

  const firstSentence = stripped.split(/[.!?\n]/)[0] || stripped;
  const stopWords = new Set([
    "the",
    "a",
    "an",
    "and",
    "or",
    "but",
    "to",
    "of",
    "in",
    "on",
    "at",
    "for",
    "with",
    "is",
    "are",
    "was",
    "were",
    "be",
    "been",
    "this",
    "that",
    "these",
    "those",
    "it",
    "its",
    "i",
    "im",
    "ive",
    "you",
    "your",
    "we",
    "they",
    "my",
    "just",
    "really",
    "very",
    "actually",
    "basically",
    "literally",
    "kind",
    "sort",
    "gonna",
    "going",
    "want",
    "like",
    "so",
    "right",
    "now",
    "here",
    "there",
  ]);

  const tokens = firstSentence
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  const meaningful = tokens.filter(
    (w) => !stopWords.has(w.toLowerCase()) && w.length > 1
  );
  const chosen = (meaningful.length >= 2 ? meaningful : tokens).slice(0, 5);
  return sanitizeGeneratedTitle(chosen.join(" "));
}

export async function deriveSmartProjectTitle(params: {
  primaryVideoPath: string;
  hasAudio: boolean;
  existingTranscript?: string;
  srtPath?: string;
  workDir?: string;
  script?: string;
  summary?: string;
  fallbackTitle?: string;
}): Promise<{ title: string; transcript?: string }> {
  const workDir = params.workDir;
  const titleDirectory = workDir && fs.existsSync(workDir) ? path.join(workDir, "work") : undefined;
  const cachedTitlePath = titleDirectory && path.join(titleDirectory, "export_title.txt");

  if (cachedTitlePath && workDir) {
    try {
      const cached = sanitizeGeneratedTitle(
        readProjectText(cachedTitlePath, workDir)
      );
      if (cached && cached.length >= 3) {
        return {
          title: cached,
          transcript: params.existingTranscript || undefined,
        };
      }
    } catch {}
  }

  const saveCachedTitle = (title: string) => {
    if (!workDir || !titleDirectory || !title) return;
    let tempPath: string | undefined;
    try {
      fs.mkdirSync(titleDirectory, { recursive: true });
      const realDirectory = fs.realpathSync(titleDirectory);
      if (!isInside(realDirectory, workDir)) return;
      tempPath = path.join(realDirectory, `.export-title-${crypto.randomUUID()}.tmp`);
      fs.writeFileSync(tempPath, title + "\n", { encoding: "utf8", flag: "wx", mode: 0o600 });
      fs.renameSync(tempPath, path.join(realDirectory, "export_title.txt"));
    } catch {
      // The cached title is optional.
    } finally {
      if (tempPath) {
        try { fs.rmSync(tempPath, { force: true }); } catch {}
      }
    }
  };

  let transcript = (params.existingTranscript || "").trim();

  if (!transcript && params.srtPath) {
    try {
      const captions = resolveSafeFile(params.srtPath, ["subtitle"]);
      const renders = fs.realpathSync(RENDERS_DIR);
      if (renders === path.join(fs.realpathSync(MEDIA_ROOT), "renders")) {
        transcript = stripSrtOrVtt(readProjectText(captions, renders));
      }
    } catch {}
  }

  if (!transcript && params.workDir) {
    transcript = readTranscriptFromWorkDir(params.workDir);
  }

  if (!transcript && params.hasAudio) {
    transcript = await quickWhisperSnippet(params.primaryVideoPath);
  }

  const sourceText =
    transcript ||
    (params.script ? cleanScriptForSummary(params.script) : "") ||
    (params.summary || "").trim();

  if (sourceText.length >= 12) {
    try {
      const llmTitle = await Promise.race<string>([
        callLlm({
          agent: "scriptwriter",
          systemPrompt:
            "You name video editing project files. Output ONLY a crisp, natural 2 to 5 word Title Case project name summarizing the topic of the video transcript. No quotes, no punctuation, no prefixes, no explanations.",
          userPrompt: `Transcript:\n${sourceText.slice(0, 1200)}`,
          maxTokens: 24,
        }).then((r) => sanitizeGeneratedTitle(r.text)),
        new Promise<string>((resolve) => setTimeout(() => resolve(""), 9_000)),
      ]);

      if (llmTitle && llmTitle.length >= 3) {
        saveCachedTitle(llmTitle);
        return { title: llmTitle, transcript: transcript || undefined };
      }
    } catch {
      // Fall through to deterministic summary
    }

    const fallbackFromText = deterministicTitleFromText(sourceText);
    if (fallbackFromText && fallbackFromText.length >= 3) {
      saveCachedTitle(fallbackFromText);
      return { title: fallbackFromText, transcript: transcript || undefined };
    }
  }

  if (
    params.fallbackTitle &&
    !looksLikeRawPromptOrGeneric(params.fallbackTitle)
  ) {
    return {
      title: sanitizeGeneratedTitle(params.fallbackTitle) || "Studio Edit",
      transcript: transcript || undefined,
    };
  }

  const fileStem = path
    .parse(params.primaryVideoPath)
    .name.replace(/[-_]+/g, " ")
    .trim();
  const cleanStem = !looksLikeRawPromptOrGeneric(fileStem)
    ? sanitizeGeneratedTitle(fileStem)
    : "";

  return {
    title: cleanStem || "Studio Edit",
    transcript: transcript || undefined,
  };
}

export function expandMediaPaths(rawPaths: string[], excludeResolved: Set<string>): string[] {
  const seen = new Set<string>(excludeResolved);
  const results: string[] = [];

  for (const raw of rawPaths) {
    if (!raw || !fs.existsSync(raw)) continue;
    const resolved = path.resolve(raw);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(resolved);
    } catch {
      continue;
    }

    if (stat.isDirectory()) {
      try {
        const entries = fs.readdirSync(resolved, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.name.startsWith(".") || !entry.isFile()) continue;
          const ext = path.extname(entry.name).toLowerCase();
          if (!SUPPORTED_MEDIA_EXTS.has(ext)) continue;
          const full = path.resolve(resolved, entry.name);
          if (seen.has(full)) continue;
          seen.add(full);
          results.push(full);
          if (results.length >= 20) return results;
        }
      } catch {}
    } else if (stat.isFile()) {
      const ext = path.extname(resolved).toLowerCase();
      if (!SUPPORTED_MEDIA_EXTS.has(ext)) continue;
      if (seen.has(resolved)) continue;
      seen.add(resolved);
      results.push(resolved);
      if (results.length >= 20) return results;
    }
  }

  return results;
}

/** Without this, music that Cutter mixed under the voice arrives at full volume. */
function musicLevels(mu: MusicLayer, frames: number, fps: number): string {
  const level = Math.min(3.98, 10 ** (mu.gainDb / 20));
  const fadeIn = Math.min(Math.round(mu.fadeIn * fps), Math.floor(frames / 2));
  const fadeOut = Math.min(Math.round(mu.fadeOut * fps), Math.floor(frames / 2));
  const at = new Map<number, number>([[0, fadeIn > 0 ? 0 : level]]);
  if (fadeIn > 0) at.set(fadeIn, level);
  if (fadeOut > 0) {
    if (!at.has(frames - fadeOut)) at.set(frames - fadeOut, level);
    at.set(frames, 0);
  }
  return `<filter><effect><name>Audio Levels</name><effectid>audiolevels</effectid><effectcategory>audiolevels</effectcategory><effecttype>audiolevels</effecttype><mediatype>audio</mediatype><parameter><parameterid>level</parameterid><name>Level</name><valuemin>0</valuemin><valuemax>3.98109</valuemax><value>${level.toFixed(5)}</value>${
    at.size > 1
      ? [...at].map(([when, value]) => `<keyframe><when>${when}</when><value>${value.toFixed(5)}</value></keyframe>`).join("")
      : ""
  }</parameter></effect></filter>`;
}

function buildPremiereXml(params: {
  title: string;
  primary: ExportClipInfo;
  extraClips: ExportClipInfo[];
  segments: SpeechSegment[];
  overlays: OverlayLayer[];
  music: MusicLayer[];
  markers?: { atSec: number; name: string; comment: string }[];
}): string {
  const { title, primary, extraClips, segments, overlays, music, markers = [] } = params;
  const spec = resolveFrameRateSpec(primary.meta.fps);
  const ntscTag = spec.ntsc ? "TRUE" : "FALSE";
  const totalSourceFrames = Math.max(
    1,
    Math.round(primary.meta.duration * spec.nominalFps)
  );
  const primaryUrl = toPosixFileUrl(primary.filePath, true);
  const safeTitle = escapeXml(title || "Studio Edit");
  const primaryName = escapeXml(primary.name);

  let timelineCursor = 0;
  const videoClipItems: string[] = [];
  const audioClipItems: string[] = [];

  const activeSegments =
    segments.length > 0
      ? segments
      : [{ start: 0, end: Math.max(0.1, primary.meta.duration) }];

  activeSegments.forEach((seg, i) => {
    const inFrame = Math.max(0, Math.round(seg.start * spec.nominalFps));
    const outFrame = Math.min(
      totalSourceFrames,
      Math.max(inFrame + 1, Math.round(seg.end * spec.nominalFps))
    );
    const segFrames = Math.max(1, outFrame - inFrame);
    const startFrame = timelineCursor;
    const endFrame = timelineCursor + segFrames;
    timelineCursor = endFrame;

    const fileBlock =
      i === 0
        ? `
          <file id="file-1">
            <name>${primaryName}</name>
            <pathurl>${escapeXml(primaryUrl)}</pathurl>
            <rate><timebase>${spec.timebase}</timebase><ntsc>${ntscTag}</ntsc></rate>
            <duration>${totalSourceFrames}</duration>
            <media>
              <video>
                <samplecharacteristics>
                  <rate><timebase>${spec.timebase}</timebase><ntsc>${ntscTag}</ntsc></rate>
                  <width>${primary.meta.width}</width>
                  <height>${primary.meta.height}</height>
                  <anamorphic>FALSE</anamorphic>
                  <pixelaspectratio>square</pixelaspectratio>
                  <fielddominance>none</fielddominance>
                </samplecharacteristics>
              </video>
              ${
                primary.meta.hasAudio
                  ? `<audio><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics><channelcount>2</channelcount></audio>`
                  : ""
              }
            </media>
          </file>`
        : `<file id="file-1"/>`;

    videoClipItems.push(`
        <clipitem id="clipitem-v-${i + 1}">
          <name>${primaryName}</name>
          <enabled>TRUE</enabled>
          <duration>${totalSourceFrames}</duration>
          <rate><timebase>${spec.timebase}</timebase><ntsc>${ntscTag}</ntsc></rate>
          <start>${startFrame}</start>
          <end>${endFrame}</end>
          <in>${inFrame}</in>
          <out>${outFrame}</out>
          ${fileBlock}
          <link><linkclipref>clipitem-v-${i + 1}</linkclipref><mediatype>video</mediatype><trackindex>1</trackindex><clipindex>${i + 1}</clipindex></link>
          ${
            primary.meta.hasAudio
              ? `<link><linkclipref>clipitem-a-${i + 1}</linkclipref><mediatype>audio</mediatype><trackindex>1</trackindex><clipindex>${i + 1}</clipindex></link>`
              : ""
          }
        </clipitem>`);

    if (primary.meta.hasAudio) {
      audioClipItems.push(`
        <clipitem id="clipitem-a-${i + 1}">
          <name>${primaryName}</name>
          <enabled>TRUE</enabled>
          <duration>${totalSourceFrames}</duration>
          <rate><timebase>${spec.timebase}</timebase><ntsc>${ntscTag}</ntsc></rate>
          <start>${startFrame}</start>
          <end>${endFrame}</end>
          <in>${inFrame}</in>
          <out>${outFrame}</out>
          <file id="file-1"/>
          <sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack>
          <link><linkclipref>clipitem-v-${i + 1}</linkclipref><mediatype>video</mediatype><trackindex>1</trackindex><clipindex>${i + 1}</clipindex></link>
          <link><linkclipref>clipitem-a-${i + 1}</linkclipref><mediatype>audio</mediatype><trackindex>1</trackindex><clipindex>${i + 1}</clipindex></link>
        </clipitem>`);
    }
  });

  // V2 overlay track (motion graphics / captions)
  const overlayTrackXml =
    overlays.length > 0
      ? `
            <track>${overlays
              .map((ov, idx) => {
                const startF = Math.max(0, Math.round(ov.startSec * spec.nominalFps));
                const durF = Math.min(
                  Math.max(1, timelineCursor - startF),
                  Math.max(1, Math.round(ov.durationSec * spec.nominalFps))
                );
                const ovUrl = toPosixFileUrl(ov.filePath, true);
                return `
              <clipitem id="clipitem-v2-${idx + 1}">
                <name>${escapeXml(ov.label)}</name>
                <enabled>TRUE</enabled>
                <duration>${durF}</duration>
                <rate><timebase>${spec.timebase}</timebase><ntsc>${ntscTag}</ntsc></rate>
                <start>${startF}</start>
                <end>${startF + durF}</end>
                <in>0</in>
                <out>${durF}</out>
                <file id="file-overlay-${idx + 1}">
                  <name>${escapeXml(path.basename(ov.filePath))}</name>
                  <pathurl>${escapeXml(ovUrl)}</pathurl>
                  <rate><timebase>${spec.timebase}</timebase><ntsc>${ntscTag}</ntsc></rate>
                  <duration>${durF}</duration>
                  <media>
                    <video>
                      <samplecharacteristics>
                        <width>${ov.meta.width || primary.meta.width}</width>
                        <height>${ov.meta.height || primary.meta.height}</height>
                      </samplecharacteristics>
                    </video>
                  </media>
                </file>
              </clipitem>`;
              })
              .join("")}
            </track>`
      : "";

  // A2 background music track
  const musicTrackXml =
    music.length > 0
      ? `
            <track>${music
              .map((mu, idx) => {
                const startF = Math.max(0, Math.round(mu.startSec * spec.nominalFps));
                const durF = Math.min(
                  Math.max(1, timelineCursor - startF),
                  Math.max(1, Math.round(mu.durationSec * spec.nominalFps))
                );
                const muUrl = toPosixFileUrl(mu.filePath, true);
                return `
              <clipitem id="clipitem-a2-${idx + 1}">
                <name>${escapeXml(mu.label)}</name>
                <enabled>TRUE</enabled>
                <duration>${durF}</duration>
                <rate><timebase>${spec.timebase}</timebase><ntsc>${ntscTag}</ntsc></rate>
                <start>${startF}</start>
                <end>${startF + durF}</end>
                <in>0</in>
                <out>${durF}</out>
                <file id="file-music-${idx + 1}">
                  <name>${escapeXml(path.basename(mu.filePath))}</name>
                  <pathurl>${escapeXml(muUrl)}</pathurl>
                  <rate><timebase>${spec.timebase}</timebase><ntsc>${ntscTag}</ntsc></rate>
                  <duration>${durF}</duration>
                  <media>
                    <audio>
                      <samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics>
                      <channelcount>2</channelcount>
                    </audio>
                  </media>
                </file>
                <sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack>
                ${musicLevels(mu, durF, spec.nominalFps)}
              </clipitem>`;
              })
              .join("")}
            </track>`
      : "";

  const extraBinItems = extraClips
    .map((clip, idx) => {
      const cSpec = resolveFrameRateSpec(clip.meta.fps);
      const cNtsc = cSpec.ntsc ? "TRUE" : "FALSE";
      const cFrames = Math.max(
        1,
        Math.round(clip.meta.duration * cSpec.nominalFps)
      );
      const cUrl = toPosixFileUrl(clip.filePath, true);
      const cName = escapeXml(clip.name);
      const fileId = `file-extra-${idx + 2}`;
      const hasVideo = clip.meta.width > 0 && clip.meta.height > 0;

      return `
        <clip id="masterclip-${idx + 2}">
          <name>${cName}</name>
          <duration>${cFrames}</duration>
          <rate><timebase>${cSpec.timebase}</timebase><ntsc>${cNtsc}</ntsc></rate>
          <media>
            ${
              hasVideo
                ? `<video>
              <track>
                <clipitem id="bin-v-${idx + 2}">
                  <name>${cName}</name>
                  <duration>${cFrames}</duration>
                  <rate><timebase>${cSpec.timebase}</timebase><ntsc>${cNtsc}</ntsc></rate>
                  <in>0</in>
                  <out>${cFrames}</out>
                  <file id="${fileId}">
                    <name>${cName}</name>
                    <pathurl>${escapeXml(cUrl)}</pathurl>
                    <rate><timebase>${cSpec.timebase}</timebase><ntsc>${cNtsc}</ntsc></rate>
                    <duration>${cFrames}</duration>
                    <media>
                      <video><samplecharacteristics><width>${clip.meta.width}</width><height>${clip.meta.height}</height></samplecharacteristics></video>
                      ${
                        clip.meta.hasAudio
                          ? `<audio><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics><channelcount>2</channelcount></audio>`
                          : ""
                      }
                    </media>
                  </file>
                </clipitem>
              </track>
            </video>`
                : ""
            }
            ${
              clip.meta.hasAudio
                ? `<audio>
              <track>
                <clipitem id="bin-a-${idx + 2}">
                  <name>${cName}</name>
                  <duration>${cFrames}</duration>
                  <rate><timebase>${cSpec.timebase}</timebase><ntsc>${cNtsc}</ntsc></rate>
                  <in>0</in>
                  <out>${cFrames}</out>
                  ${
                    hasVideo
                      ? `<file id="${fileId}"/>`
                      : `<file id="${fileId}"><name>${cName}</name><pathurl>${escapeXml(
                          cUrl
                        )}</pathurl><rate><timebase>${cSpec.timebase}</timebase><ntsc>${cNtsc}</ntsc></rate><duration>${cFrames}</duration><media><audio><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics><channelcount>2</channelcount></audio></media></file>`
                  }
                </clipitem>
              </track>
            </audio>`
                : ""
            }
          </media>
        </clip>`;
    })
    .join("");

  const binSection =
    extraClips.length > 0
      ? `
      <bin id="bin-source-footage">
        <name>Source Footage</name>
        <children>${extraBinItems}
        </children>
      </bin>`
      : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="5">
  <project>
    <name>${safeTitle}</name>
    <children>
      <sequence id="sequence-1">
        <name>${safeTitle}</name>
        <duration>${timelineCursor}</duration>
        <rate>
          <timebase>${spec.timebase}</timebase>
          <ntsc>${ntscTag}</ntsc>
        </rate>
        <timecode>
          <rate><timebase>${spec.timebase}</timebase><ntsc>${ntscTag}</ntsc></rate>
          <string>00:00:00:00</string>
          <frame>0</frame>
          <displayformat>NDF</displayformat>
        </timecode>
        <media>
          <video>
            <format>
              <samplecharacteristics>
                <rate><timebase>${spec.timebase}</timebase><ntsc>${ntscTag}</ntsc></rate>
                <width>${primary.meta.width}</width>
                <height>${primary.meta.height}</height>
                <anamorphic>FALSE</anamorphic>
                <pixelaspectratio>square</pixelaspectratio>
                <fielddominance>none</fielddominance>
              </samplecharacteristics>
            </format>
            <track>${videoClipItems.join("")}
            </track>${overlayTrackXml}
          </video>
          ${
            primary.meta.hasAudio || music.length > 0
              ? `<audio>
            <numOutputChannels>2</numOutputChannels>
            <format>
              <samplecharacteristics>
                <depth>16</depth>
                <samplerate>48000</samplerate>
              </samplecharacteristics>
            </format>
            ${
              primary.meta.hasAudio
                ? `<track>${audioClipItems.join("")}
            </track>`
                : ""
            }${musicTrackXml}
          </audio>`
              : ""
          }
        </media>${markers
          .map((m) => `
        <marker><name>${escapeXml(m.name)}</name><comment>${escapeXml(m.comment)}</comment><in>${Math.min(
          Math.max(0, timelineCursor - 1), Math.round(m.atSec * spec.nominalFps))}</in><out>-1</out></marker>`)
          .join("")}
      </sequence>${binSection}
    </children>
  </project>
</xmeml>
`;
}

function buildDaVinciFcpxml(params: {
  title: string;
  primary: ExportClipInfo;
  extraClips: ExportClipInfo[];
  segments: SpeechSegment[];
  overlays: OverlayLayer[];
  music: MusicLayer[];
}): string {
  const { title, primary, extraClips, segments, overlays, music } = params;
  const spec = resolveFrameRateSpec(primary.meta.fps);
  const frameDurationStr = `${spec.frameDurNum}/${spec.frameDurDen}s`;
  const totalSourceFrames = Math.max(
    1,
    Math.round(primary.meta.duration * spec.nominalFps)
  );
  const primaryDurationStr = framesToFcpxmlTime(totalSourceFrames, spec);
  const safeTitle = escapeXml(title || "Studio Edit");
  const primaryUrl = toPosixFileUrl(primary.filePath, false);
  const formatName = `FFVideoFormat${primary.meta.height}p${Math.round(
    spec.nominalFps
  )}`;

  const activeSegments =
    segments.length > 0
      ? segments
      : [{ start: 0, end: Math.max(0.1, primary.meta.duration) }];

  let nextResourceId = 3;
  const extraAssets: string[] = [];

  // Register overlay assets
  const overlayRefs = overlays.map((ov) => {
    const refId = `r${nextResourceId++}`;
    const ovFrames = Math.max(1, Math.round(ov.durationSec * spec.nominalFps));
    const ovDur = framesToFcpxmlTime(ovFrames, spec);
    const ovUrl = toPosixFileUrl(ov.filePath, false);
    extraAssets.push(
      `    <asset id="${refId}" name="${escapeXml(
        ov.label
      )}" start="0s" duration="${ovDur}" hasVideo="1" format="r1" hasAudio="0">\n      <media-rep kind="original-media" src="${escapeXml(
        ovUrl
      )}"/>\n    </asset>`
    );
    return { refId, ov, ovFrames };
  });

  // Register music assets
  const musicRefs = music.map((mu) => {
    const refId = `r${nextResourceId++}`;
    const muFrames = Math.max(1, Math.round(mu.durationSec * spec.nominalFps));
    const muDur = framesToFcpxmlTime(muFrames, spec);
    const muUrl = toPosixFileUrl(mu.filePath, false);
    extraAssets.push(
      `    <asset id="${refId}" name="${escapeXml(
        mu.label
      )}" start="0s" duration="${muDur}" hasVideo="0" hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000">\n      <media-rep kind="original-media" src="${escapeXml(
        muUrl
      )}"/>\n    </asset>`
    );
    return { refId, mu, muFrames };
  });

  // Calculate total timeline frames first
  const segFrameList = activeSegments.map((seg) => {
    const inFrame = Math.max(0, Math.round(seg.start * spec.nominalFps));
    const outFrame = Math.min(
      totalSourceFrames,
      Math.max(inFrame + 1, Math.round(seg.end * spec.nominalFps))
    );
    return { inFrame, segFrames: Math.max(1, outFrame - inFrame) };
  });
  const totalTimelineFrames = segFrameList.reduce((acc, s) => acc + s.segFrames, 0);

  let timelineCursorFrames = 0;
  const spineClips: string[] = [];

  segFrameList.forEach(({ inFrame, segFrames }, idx) => {
    const offsetStr = framesToFcpxmlTime(timelineCursorFrames, spec);
    const startStr = framesToFcpxmlTime(inFrame, spec);
    const durStr = framesToFcpxmlTime(segFrames, spec);
    timelineCursorFrames += segFrames;

    // Attach connected overlay (lane=1) and music (lane=-1) to the first spine clip
    if (idx === 0 && (overlayRefs.length > 0 || musicRefs.length > 0)) {
      const connected: string[] = [];
      for (const { refId, ov, ovFrames } of overlayRefs) {
        const clampedFrames = Math.min(totalTimelineFrames, ovFrames);
        const ovOffset = framesToFcpxmlTime(
          inFrame + Math.round(ov.startSec * spec.nominalFps),
          spec
        );
        connected.push(
          `              <asset-clip ref="${refId}" lane="1" offset="${ovOffset}" name="${escapeXml(
            ov.label
          )}" start="0s" duration="${framesToFcpxmlTime(
            clampedFrames,
            spec
          )}" format="r1" tcFormat="NDF"/>`
        );
      }
      for (const { refId, mu, muFrames } of musicRefs) {
        const clampedFrames = Math.min(totalTimelineFrames, muFrames);
        const muOffset = framesToFcpxmlTime(
          inFrame + Math.round(mu.startSec * spec.nominalFps),
          spec
        );
        connected.push(
          `              <asset-clip ref="${refId}" lane="-1" offset="${muOffset}" name="${escapeXml(
            mu.label
          )}" start="0s" duration="${framesToFcpxmlTime(
            clampedFrames,
            spec
          )}" tcFormat="NDF"/>`
        );
      }
      spineClips.push(
        `            <asset-clip ref="r2" offset="${offsetStr}" name="${escapeXml(
          primary.name
        )}" start="${startStr}" duration="${durStr}" format="r1" tcFormat="NDF">\n${connected.join(
          "\n"
        )}\n            </asset-clip>`
      );
    } else {
      spineClips.push(
        `            <asset-clip ref="r2" offset="${offsetStr}" name="${escapeXml(
          primary.name
        )}" start="${startStr}" duration="${durStr}" format="r1" tcFormat="NDF"/>`
      );
    }
  });

  const seqDurationStr = framesToFcpxmlTime(timelineCursorFrames, spec);

  const extraEventClips: string[] = [];
  extraClips.forEach((clip) => {
    const assetId = `r${nextResourceId++}`;
    const cSpec = resolveFrameRateSpec(clip.meta.fps);
    const cFrames = Math.max(
      1,
      Math.round(clip.meta.duration * cSpec.nominalFps)
    );
    const cDur = framesToFcpxmlTime(cFrames, cSpec);
    const cUrl = toPosixFileUrl(clip.filePath, false);
    const hasVideo = clip.meta.width > 0 && clip.meta.height > 0;
    const videoAttrs = hasVideo ? ` hasVideo="1" format="r1"` : ` hasVideo="0"`;
    const audioAttrs = clip.meta.hasAudio
      ? ` hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000"`
      : ` hasAudio="0"`;

    extraAssets.push(
      `    <asset id="${assetId}" name="${escapeXml(
        clip.name
      )}" start="0s" duration="${cDur}"${videoAttrs}${audioAttrs}>\n      <media-rep kind="original-media" src="${escapeXml(
        cUrl
      )}"/>\n    </asset>`
    );

    extraEventClips.push(
      `      <asset-clip ref="${assetId}" name="${escapeXml(
        clip.name
      )}" start="0s" duration="${cDur}" tcFormat="NDF"/>`
    );
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.10">
  <resources>
    <format id="r1" name="${escapeXml(
      formatName
    )}" frameDuration="${frameDurationStr}" width="${primary.meta.width}" height="${
    primary.meta.height
  }" colorSpace="1-1-1 (Rec. 709)"/>
    <asset id="r2" name="${escapeXml(
      primary.name
    )}" start="0s" duration="${primaryDurationStr}" hasVideo="1" format="r1"${
    primary.meta.hasAudio
      ? ` hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000"`
      : ` hasAudio="0"`
  }>
      <media-rep kind="original-media" src="${escapeXml(primaryUrl)}"/>
    </asset>${extraAssets.length ? `\n${extraAssets.join("\n")}` : ""}
  </resources>
  <library>
    <event name="${safeTitle}">
      <project name="${safeTitle}">
        <sequence format="r1" duration="${seqDurationStr}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k">
          <spine>
${spineClips.join("\n")}
          </spine>
        </sequence>
      </project>${
        extraEventClips.length ? `\n${extraEventClips.join("\n")}` : ""
      }
    </event>
  </library>
</fcpxml>
`;
}

function makeBangOnAssetId(filePath: string, index: number): string {
  const stem = path
    .parse(filePath)
    .name.replace(/[^a-zA-Z0-9_-]+/g, "_")
    .slice(0, 32);
  const hash = crypto
    .createHash("sha1")
    .update(filePath)
    .digest("hex")
    .slice(0, 6);
  return `${stem || `clip_${index}`}_${hash}`;
}

function buildBangOnEditorProject(params: {
  title: string;
  primary: ExportClipInfo;
  extraClips: ExportClipInfo[];
  segments: SpeechSegment[];
  overlays: OverlayLayer[];
  music: MusicLayer[];
  words: TimedWord[];
  audioEnvelope?: number[] | null;
}) {
  const {
    title,
    primary,
    extraClips,
    segments,
    overlays,
    music,
    words,
    audioEnvelope,
  } = params;
  // Swift ISO8601DateFormatter expects UTC without fractional seconds
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");

  const allClips = [primary, ...extraClips];
  const primaryAssetId = makeBangOnAssetId(primary.filePath, 0);

  const media = allClips.map((clip, idx) => {
    const spec = resolveFrameRateSpec(clip.meta.fps);
    const id = idx === 0 ? primaryAssetId : makeBangOnAssetId(clip.filePath, idx);
    return {
      duration: Math.max(0.1, Number(clip.meta.duration || 0)),
      fpsDen: spec.fpsDen,
      fpsNum: spec.fpsNum,
      hasAudio: Boolean(clip.meta.hasAudio),
      height: clip.meta.height || 0,
      id,
      path: path.resolve(clip.filePath),
      width: clip.meta.width || 0,
    };
  });

  const sourceDuration = Math.max(0.1, primary.meta.duration);
  const sourceSegments = segments
    .map(({ start, end }) => ({ start: Math.max(0, start), end: Math.min(sourceDuration, end) }))
    .filter(({ start, end }) => Number.isFinite(start) && Number.isFinite(end) && end > start);
  const activeSegments = sourceSegments.length > 0 ? sourceSegments : [{ start: 0, end: sourceDuration }];

  const clips = activeSegments.map(({ start, end }) => ({
    assetId: primaryAssetId,
    id: crypto.randomUUID().toUpperCase(),
    srcIn: start,
    srcOut: end,
  }));

  const totalCutDuration = clips.reduce((acc, c) => acc + (c.srcOut - c.srcIn), 0);

  // Cutter places layers in timeline time. Bang On Pro pins them to a kept source frame.
  function placeLayer(startSec: number, durationSec: number) {
    if (!Number.isFinite(startSec) || !Number.isFinite(durationSec) || durationSec <= 0) return;
    const start = Math.max(0, startSec);
    if (start >= totalCutDuration) return;
    let remaining = start;
    for (const clip of clips) {
      const length = clip.srcOut - clip.srcIn;
      if (remaining < length) {
        return {
          anchorAsset: primaryAssetId,
          anchorSource: clip.srcIn + remaining,
          duration: Math.min(totalCutDuration - start, durationSec),
        };
      }
      remaining -= length;
    }
  }

  // Compute removed gaps between cuts so Bang On Editor's Cuts tab lets the editor restore them
  const removed: {
    assetId: string;
    id: string;
    note: string;
    reason: string;
    restored: boolean;
    span: { start: number; end: number };
  }[] = [];

  if (clips.length > 1) {
    if (clips[0].srcIn > 0.15) {
      removed.push({
        assetId: primaryAssetId,
        id: crypto.randomUUID().toUpperCase(),
        note: "Trimmed intro",
        reason: "lead",
        restored: false,
        span: { start: 0, end: clips[0].srcIn },
      });
    }
    for (let i = 0; i < clips.length - 1; i++) {
      const gapStart = clips[i].srcOut;
      const gapEnd = clips[i + 1].srcIn;
      if (gapEnd - gapStart >= 0.08) {
        removed.push({
          assetId: primaryAssetId,
          id: crypto.randomUUID().toUpperCase(),
          note: gapEnd - gapStart > 3 ? "Trimmed take / section" : "Trimmed pause",
          reason: gapEnd - gapStart > 3 ? "repeatedTake" : "silence",
          restored: false,
          span: { start: gapStart, end: gapEnd },
        });
      }
    }
  }

  // Separate editable purple Graphics track (G) for ProRes 4444 alpha overlays
  const graphics = overlays.flatMap((ov) => {
    const placement = placeLayer(ov.startSec, Math.min(ov.meta.duration, ov.durationSec));
    if (!placement) return [];
    return [{
      ...placement,
      brief: `Motion graphics layer (${ov.label})`,
      captions: false,
      id: `g${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`,
      label: ov.label,
      movie: path.resolve(ov.filePath),
      revisions: [],
      status: "ready",
      version: 1,
    }];
  });

  // Separate editable A2 Music track
  const soundFiles = music.map((mu) => ({
    duration: Math.max(0.1, mu.durationSec),
    path: path.resolve(mu.filePath),
  }));

  const sounds = music.flatMap((mu) => {
    const placement = placeLayer(mu.startSec, mu.durationSec);
    if (!placement) return [];
    return [{
      ...placement,
      duckDb: 4,
      fadeIn: mu.fadeIn,
      fadeOut: mu.fadeOut,
      gainDb: mu.gainDb,
      id: `s${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`,
      kind: "music",
      path: path.resolve(mu.filePath),
      srcIn: 0,
    }];
  });

  const projectObj = {
    aspectRatio: "source",
    clips,
    createdAt: nowIso,
    graphics,
    media,
    name: title || "Studio Edit",
    notes: [],
    order: media.map((m) => m.id),
    pacing: "tight",
    removed,
    soundFiles,
    sounds,
    updatedAt: nowIso,
    version: 2,
  };

  let analysisJson: string | undefined;
  if (words.length > 0 || (audioEnvelope && audioEnvelope.length > 0)) {
    const hop = 0.05;
    let envelope: number[];
    if (audioEnvelope && audioEnvelope.length > 0) {
      envelope = audioEnvelope;
    } else {
      const sampleCount = Math.max(
        1,
        Math.ceil(Math.max(0.1, primary.meta.duration) / hop)
      );
      envelope = new Array<number>(sampleCount).fill(-52);
      for (const seg of activeSegments) {
        const a = Math.max(0, Math.floor(seg.start / hop));
        const b = Math.min(sampleCount - 1, Math.ceil(seg.end / hop));
        for (let i = a; i <= b; i++) {
          envelope[i] = -18;
        }
      }
    }
    analysisJson = JSON.stringify(
      {
        assetId: primaryAssetId,
        envelope,
        hop,
        noiseFloorDb: -55,
        speech: activeSegments.map((s) => ({ start: s.start, end: s.end })),
        speechLevelDb: -16,
        thresholdDb: -38,
        transcribed: words.length > 0,
        words: words.map((w) => ({
          end: w.end,
          start: w.start,
          text: w.text,
        })),
      },
      null,
      2
    );
  }

  return {
    project: projectObj,
    primaryAssetId,
    analysisJson,
  };
}

export interface ResolvedTimeline {
  renderedVideo: string;
  renderedMeta: VideoMeta;
  primary: ExportClipInfo;
  /** Empty when Cutter left no record of its cuts, so the rendered video stands in for them. */
  segments: SpeechSegment[];
  overlays: OverlayLayer[];
  music: MusicLayer[];
  words: TimedWord[];
}

/** Work out the editable layers behind a cut: the source, what was kept, graphics and music. */
export async function resolveTimeline(params: {
  primaryVideoPath: string;
  extraFootagePaths?: string[];
  segments?: SpeechSegment[];
  workDir?: string;
}): Promise<ResolvedTimeline> {
  ensureMediaDirs();

  const resolvedFallbackVideo = resolveSafeFile(params.primaryVideoPath, ["video"]);

  const fallbackMeta = await probeVideo(resolvedFallbackVideo);

  // Discover editable multi-track layers from Cutter's workDir (raw video + cuts + overlays + music + word timestamps)
  const discovered = await discoverCutterTimeline({
    workDir: params.workDir,
    primaryVideoPath: resolvedFallbackVideo,
    footagePaths: params.extraFootagePaths || [],
    fallbackDurationSec: fallbackMeta.duration,
  });

  // Prefer clean raw footage + individual cut segments when available!
  const useEditableRaw =
    Boolean(discovered.rawVideoPath) && discovered.segments.length > 0;
  const effectivePrimaryPath = useEditableRaw
    ? discovered.rawVideoPath!
    : resolvedFallbackVideo;
  const effectivePrimaryMeta = useEditableRaw
    ? await probeVideo(effectivePrimaryPath)
    : fallbackMeta;

  const primary: ExportClipInfo = {
    filePath: effectivePrimaryPath,
    name: path.basename(effectivePrimaryPath),
    meta: effectivePrimaryMeta,
  };

  const segments =
    params.segments && params.segments.length > 0
      ? params.segments
      : useEditableRaw
      ? discovered.segments
      : [];

  return {
    renderedVideo: resolvedFallbackVideo,
    renderedMeta: fallbackMeta,
    primary,
    segments,
    overlays: discovered.overlays,
    music: discovered.music,
    words: discovered.words,
  };
}

function writeBrief(projectDir: string, brief: EditingBrief) {
  fs.writeFileSync(path.join(projectDir, "editing-brief.json"), JSON.stringify(brief, null, 2) + "\n", "utf-8");
  fs.writeFileSync(path.join(projectDir, "editing-brief.md"), briefMarkdown(brief), "utf-8");
}

export async function exportVideoProject(params: {
  format: ProjectExportFormat;
  title: string;
  primaryVideoPath: string;
  extraFootagePaths?: string[];
  segments?: SpeechSegment[];
  existingTranscript?: string;
  srtPath?: string;
  workDir?: string;
  script?: string;
  summary?: string;
  /** The approved brief to send along. Required for "filmcraft", added beside project.json for "bangon". */
  brief?: EditingBrief;
}): Promise<ProjectExportResult> {
  const discovered = await resolveTimeline(params);
  const {
    primary,
    segments,
    renderedVideo: resolvedFallbackVideo,
    renderedMeta: fallbackMeta,
  } = discovered;
  const effectivePrimaryPath = primary.filePath;
  const effectivePrimaryMeta = primary.meta;

  const smart = await deriveSmartProjectTitle({
    primaryVideoPath: resolvedFallbackVideo,
    hasAudio: fallbackMeta.hasAudio,
    existingTranscript: params.existingTranscript,
    srtPath: params.srtPath,
    workDir: params.workDir,
    script: params.script,
    summary: params.summary,
    fallbackTitle: params.title,
  });

  const projectTitle = smart.title;

  const excludeSet = new Set<string>([effectivePrimaryPath]);
  for (const ov of discovered.overlays) excludeSet.add(ov.filePath);
  for (const mu of discovered.music) excludeSet.add(mu.filePath);

  const extraPaths = expandMediaPaths(
    params.extraFootagePaths || [],
    excludeSet
  );
  const extraClips: ExportClipInfo[] = [];
  for (const ep of extraPaths) {
    try {
      const m = await probeVideo(ep);
      extraClips.push({
        filePath: ep,
        name: path.basename(ep),
        meta: m,
      });
    } catch {
      // Skip non-media or unreadable files
    }
  }

  const slug = slugifyTitle(projectTitle);
  const cutCount = Math.max(1, segments.length);

  if (params.format === "premiere") {
    const content = buildPremiereXml({
      title: projectTitle,
      primary,
      extraClips,
      segments,
      overlays: discovered.overlays,
      music: discovered.music,
    });
    const filename = `${slug}-premiere.xml`;
    const outPath = path.join(EXPORTS_DIR, filename);
    fs.writeFileSync(outPath, content, "utf-8");

    return {
      format: params.format,
      projectTitle,
      filePath: outPath,
      filename,
      downloadUrl: `/api/media/stream?path=${encodeURIComponent(
        outPath
      )}&download=1&filename=${encodeURIComponent(filename)}`,
      clipCount: 1 + extraClips.length,
      cutCount,
      hasOverlayTrack: discovered.overlays.length > 0,
      hasMusicTrack: discovered.music.length > 0,
      width: effectivePrimaryMeta.width,
      height: effectivePrimaryMeta.height,
      fps: effectivePrimaryMeta.fps,
      durationSec: effectivePrimaryMeta.duration,
      transcriptUsed: smart.transcript,
    };
  }

  if (params.format === "davinci") {
    const content = buildDaVinciFcpxml({
      title: projectTitle,
      primary,
      extraClips,
      segments,
      overlays: discovered.overlays,
      music: discovered.music,
    });
    const filename = `${slug}-davinci.fcpxml`;
    const outPath = path.join(EXPORTS_DIR, filename);
    fs.writeFileSync(outPath, content, "utf-8");

    return {
      format: params.format,
      projectTitle,
      filePath: outPath,
      filename,
      downloadUrl: `/api/media/stream?path=${encodeURIComponent(
        outPath
      )}&download=1&filename=${encodeURIComponent(filename)}`,
      clipCount: 1 + extraClips.length,
      cutCount,
      hasOverlayTrack: discovered.overlays.length > 0,
      hasMusicTrack: discovered.music.length > 0,
      width: effectivePrimaryMeta.width,
      height: effectivePrimaryMeta.height,
      fps: effectivePrimaryMeta.fps,
      durationSec: effectivePrimaryMeta.duration,
      transcriptUsed: smart.transcript,
    };
  }

  if (params.format === "filmcraft") {
    const { brief } = params;
    if (!brief) throw new Error("Review and approve the editing brief first.");
    // The finished cut goes in the bin, so the editor can check the timeline against it.
    if (resolvedFallbackVideo !== effectivePrimaryPath && !extraClips.some((c) => c.filePath === resolvedFallbackVideo)) {
      extraClips.unshift({ filePath: resolvedFallbackVideo, name: `Finished cut v${brief.cut.version}`, meta: fallbackMeta });
    }
    const projectDir = fs.mkdtempSync(path.join(EXPORTS_DIR, `${slug}-handoff-`));
    const outPath = path.join(projectDir, `${slug}.xml`);
    fs.writeFileSync(outPath, buildPremiereXml({
      title: projectTitle, primary, extraClips, segments,
      overlays: discovered.overlays, music: discovered.music, markers: briefMarkers(brief),
    }), "utf-8");
    writeBrief(projectDir, brief);
    return {
      format: params.format,
      projectTitle,
      filePath: outPath,
      projectDir,
      filename: path.basename(outPath),
      downloadUrl: `/api/media/stream?path=${encodeURIComponent(outPath)}&download=1&filename=${encodeURIComponent(path.basename(outPath))}`,
      clipCount: 1 + extraClips.length,
      cutCount,
      hasOverlayTrack: discovered.overlays.length > 0,
      hasMusicTrack: discovered.music.length > 0,
      width: effectivePrimaryMeta.width,
      height: effectivePrimaryMeta.height,
      fps: effectivePrimaryMeta.fps,
      durationSec: effectivePrimaryMeta.duration,
      transcriptUsed: smart.transcript,
    };
  }

  // Native Bang On Pro project folder containing project.json + cache/<assetId>/analysis.json
  const audioEnvelope = effectivePrimaryMeta.hasAudio
    ? await computeAudioEnvelopeDb({
        audioSourcePath: effectivePrimaryPath,
        durationSec: effectivePrimaryMeta.duration,
        hopSec: 0.05,
      })
    : null;

  const built = buildBangOnEditorProject({
    title: projectTitle,
    primary,
    extraClips,
    segments,
    overlays: discovered.overlays,
    music: discovered.music,
    words: discovered.words,
    audioEnvelope,
  });
  // Each export is a new editable project. An older export may contain edits and caches.
  const projectDir = fs.mkdtempSync(path.join(EXPORTS_DIR, `${slug}-bangon-pro-`));
  const outPath = path.join(projectDir, "project.json");
  fs.writeFileSync(outPath, JSON.stringify(built.project, null, 2) + "\n", "utf-8");

  // Beside project.json, not in it: the app rewrites that file and keeps only the fields it knows.
  if (params.brief) writeBrief(projectDir, params.brief);

  if (built.analysisJson) {
    const cacheDir = path.join(projectDir, "cache", built.primaryAssetId);
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(
      path.join(cacheDir, "analysis.json"),
      built.analysisJson,
      "utf-8"
    );
  }

  const downloadFilename = `${slug}-bangon-pro.json`;

  return {
    format: params.format,
    projectTitle,
    filePath: outPath,
    projectDir,
    filename: downloadFilename,
    downloadUrl: `/api/media/stream?path=${encodeURIComponent(
      outPath
    )}&download=1&filename=${encodeURIComponent(downloadFilename)}`,
    clipCount: 1 + extraClips.length,
    cutCount: built.project.clips.length,
    hasOverlayTrack: built.project.graphics.length > 0,
    hasMusicTrack: built.project.sounds.length > 0,
    width: effectivePrimaryMeta.width,
    height: effectivePrimaryMeta.height,
    fps: effectivePrimaryMeta.fps,
    durationSec: effectivePrimaryMeta.duration,
    transcriptUsed: smart.transcript,
  };
}
