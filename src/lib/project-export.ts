import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { callLlm } from "./llm";
import type { SpeechSegment, VideoMeta } from "./types";
import { EXPORTS_DIR, ensureMediaDirs, probeVideo } from "./video-engine";

const execFileAsync = promisify(execFile);

const EXTENDED_PATH = [
  "/opt/homebrew/bin",
  "/usr/local/bin",
  process.env.HOME ? `${process.env.HOME}/.local/bin` : "",
  process.env.PATH || "",
]
  .filter(Boolean)
  .join(":");

const EXEC_ENV = { ...process.env, PATH: EXTENDED_PATH };

export type ProjectExportFormat = "premiere" | "davinci" | "bangon";

export interface ExportClipInfo {
  filePath: string;
  name: string;
  meta: VideoMeta;
}

export interface ProjectExportResult {
  format: ProjectExportFormat;
  projectTitle: string;
  filePath: string;
  projectDir?: string;
  filename: string;
  downloadUrl: string;
  clipCount: number;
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

function resolveFrameRateSpec(fpsRaw: number): FrameRateSpec {
  const fps = Number.isFinite(fpsRaw) && fpsRaw > 0 ? fpsRaw : 30;
  if (Math.abs(fps - 23.976) < 0.08) {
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
  if (Math.abs(fps - 29.97) < 0.08) {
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
  if (Math.abs(fps - 59.94) < 0.12) {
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

export function findBangOnEditorAppPath(): string | null {
  if (process.platform !== "darwin") return null;
  const candidates = [
    path.join(os.homedir(), "Applications", "Bang On Editor.app"),
    "/Applications/Bang On Editor.app",
    path.join(os.homedir(), "Applications", "BangOn Editor.app"),
    "/Applications/BangOn Editor.app",
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export function isBangOnEditorInstalled(): boolean {
  return findBangOnEditorAppPath() !== null;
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

  // Prefer final/cut transcripts over raw ones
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
      const raw = fs.readFileSync(file, "utf-8");
      if (file.endsWith(".json")) {
        const parsed = JSON.parse(raw) as
          | { text?: string; words?: { text?: string; word?: string }[] }
          | { text?: string; word?: string }[];
        if (Array.isArray(parsed)) {
          const text = parsed
            .map((w) => w.text || w.word || "")
            .join(" ")
            .replace(/\s+/g, " ")
            .trim();
          if (text.length >= 12) return text.slice(0, 2000);
        } else if (parsed.text && parsed.text.trim().length >= 12) {
          return parsed.text.trim().slice(0, 2000);
        } else if (Array.isArray(parsed.words)) {
          const text = parsed.words
            .map((w) => w.text || w.word || "")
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

async function quickWhisperSnippet(videoPath: string): Promise<string> {
  const modelPath = findWhisperModelPath();
  if (!modelPath) return "";

  const tmpWav = path.join(
    os.tmpdir(),
    `asklibz-title-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.wav`
  );

  try {
    await execFileAsync(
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

    const { stdout } = await execFileAsync(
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
  let transcript = (params.existingTranscript || "").trim();

  if (!transcript && params.srtPath && fs.existsSync(params.srtPath)) {
    try {
      transcript = stripSrtOrVtt(fs.readFileSync(params.srtPath, "utf-8"));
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
        return { title: llmTitle, transcript: transcript || undefined };
      }
    } catch {
      // Fall through to deterministic summary
    }

    const fallbackFromText = deterministicTitleFromText(sourceText);
    if (fallbackFromText && fallbackFromText.length >= 3) {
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

function expandMediaPaths(rawPaths: string[], excludeResolved: string): string[] {
  const seen = new Set<string>([excludeResolved]);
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

function buildPremiereXml(params: {
  title: string;
  primary: ExportClipInfo;
  extraClips: ExportClipInfo[];
  segments: SpeechSegment[];
}): string {
  const { title, primary, extraClips, segments } = params;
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
            </track>
          </video>
          ${
            primary.meta.hasAudio
              ? `<audio>
            <numOutputChannels>2</numOutputChannels>
            <format>
              <samplecharacteristics>
                <depth>16</depth>
                <samplerate>48000</samplerate>
              </samplecharacteristics>
            </format>
            <track>${audioClipItems.join("")}
            </track>
          </audio>`
              : ""
          }
        </media>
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
}): string {
  const { title, primary, extraClips, segments } = params;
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

  let timelineCursorFrames = 0;
  const spineClips: string[] = [];

  activeSegments.forEach((seg) => {
    const inFrame = Math.max(0, Math.round(seg.start * spec.nominalFps));
    const outFrame = Math.min(
      totalSourceFrames,
      Math.max(inFrame + 1, Math.round(seg.end * spec.nominalFps))
    );
    const segFrames = Math.max(1, outFrame - inFrame);
    const offsetStr = framesToFcpxmlTime(timelineCursorFrames, spec);
    const startStr = framesToFcpxmlTime(inFrame, spec);
    const durStr = framesToFcpxmlTime(segFrames, spec);
    timelineCursorFrames += segFrames;

    spineClips.push(
      `            <asset-clip ref="r2" offset="${offsetStr}" name="${escapeXml(
        primary.name
      )}" start="${startStr}" duration="${durStr}" format="r1" tcFormat="NDF"/>`
    );
  });

  const seqDurationStr = framesToFcpxmlTime(timelineCursorFrames, spec);

  const extraAssets: string[] = [];
  const extraEventClips: string[] = [];
  extraClips.forEach((clip, idx) => {
    const assetId = `r${idx + 3}`;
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

function buildBangOnEditorProjectJson(params: {
  title: string;
  primary: ExportClipInfo;
  extraClips: ExportClipInfo[];
  segments: SpeechSegment[];
}): string {
  const { title, primary, extraClips, segments } = params;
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

  const activeSegments =
    segments.length > 0
      ? segments
      : [{ start: 0, end: Math.max(0.1, primary.meta.duration) }];

  const clips = activeSegments.map((seg) => {
    const srcIn = Math.max(0, Number(seg.start));
    const srcOut = Math.min(
      Math.max(0.1, primary.meta.duration),
      Math.max(srcIn + 0.04, Number(seg.end))
    );
    return {
      assetId: primaryAssetId,
      id: crypto.randomUUID().toUpperCase(),
      srcIn,
      srcOut,
    };
  });

  const projectObj = {
    aspectRatio: "source",
    clips,
    createdAt: nowIso,
    media,
    name: title || "Studio Edit",
    notes: [],
    order: media.map((m) => m.id),
    pacing: "tight",
    removed: [],
    updatedAt: nowIso,
    version: 2,
  };

  return JSON.stringify(projectObj, null, 2) + "\n";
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
}): Promise<ProjectExportResult> {
  ensureMediaDirs();

  const resolvedPrimary = path.resolve(params.primaryVideoPath);
  if (!fs.existsSync(resolvedPrimary)) {
    throw new Error(`Video file not found: ${resolvedPrimary}`);
  }

  const primaryMeta = await probeVideo(resolvedPrimary);
  const primary: ExportClipInfo = {
    filePath: resolvedPrimary,
    name: path.basename(resolvedPrimary),
    meta: primaryMeta,
  };

  const smart = await deriveSmartProjectTitle({
    primaryVideoPath: resolvedPrimary,
    hasAudio: primaryMeta.hasAudio,
    existingTranscript: params.existingTranscript,
    srtPath: params.srtPath,
    workDir: params.workDir,
    script: params.script,
    summary: params.summary,
    fallbackTitle: params.title,
  });

  const projectTitle = smart.title;

  const extraPaths = expandMediaPaths(
    params.extraFootagePaths || [],
    resolvedPrimary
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

  const segments = params.segments || [];
  const slug = slugifyTitle(projectTitle);

  if (params.format === "premiere") {
    const content = buildPremiereXml({
      title: projectTitle,
      primary,
      extraClips,
      segments,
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
      width: primaryMeta.width,
      height: primaryMeta.height,
      fps: primaryMeta.fps,
      durationSec: primaryMeta.duration,
      transcriptUsed: smart.transcript,
    };
  }

  if (params.format === "davinci") {
    const content = buildDaVinciFcpxml({
      title: projectTitle,
      primary,
      extraClips,
      segments,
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
      width: primaryMeta.width,
      height: primaryMeta.height,
      fps: primaryMeta.fps,
      durationSec: primaryMeta.duration,
      transcriptUsed: smart.transcript,
    };
  }

  // Native Bang On Editor project folder containing project.json
  const projectDir = path.join(EXPORTS_DIR, `${slug}-bangon-editor`);
  if (!fs.existsSync(projectDir)) {
    fs.mkdirSync(projectDir, { recursive: true });
  }
  const outPath = path.join(projectDir, "project.json");
  const content = buildBangOnEditorProjectJson({
    title: projectTitle,
    primary,
    extraClips,
    segments,
  });
  fs.writeFileSync(outPath, content, "utf-8");

  const downloadFilename = `${slug}-bangon-editor.json`;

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
    width: primaryMeta.width,
    height: primaryMeta.height,
    fps: primaryMeta.fps,
    durationSec: primaryMeta.duration,
    transcriptUsed: smart.transcript,
  };
}
