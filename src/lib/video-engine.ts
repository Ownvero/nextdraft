import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { verifyRenderedVideo } from "./render-integrity";
import { defaultExportResolution, selectExportCanvas, type ExportResolution } from "./export-resolution";
import type { RenderStats, SpeechSegment, VideoMeta } from "./types";
import { childEnv, execTool } from "./platform";



const EXEC_ENV = childEnv({}, { inherit: true });

export const MEDIA_ROOT = path.join(process.cwd(), "data", "media");
export const RAW_DIR = path.join(MEDIA_ROOT, "raw");
export const RENDERS_DIR = path.join(MEDIA_ROOT, "renders");
export const EXPORTS_DIR = path.join(MEDIA_ROOT, "exports");

const WHISPER_MODEL_CANDIDATES = [
  path.join(os.homedir(), ".cache", "hyperframes", "whisper", "models", "ggml-small.en.bin"),
  path.join(os.homedir(), ".cache", "whisper", "ggml-small.en.bin"),
  path.join(os.homedir(), ".cache", "whisper", "ggml-base.en.bin"),
];

export function ensureMediaDirs() {
  for (const dir of [MEDIA_ROOT, RAW_DIR, RENDERS_DIR, EXPORTS_DIR]) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }
}

export interface CaptionCue {
  index: number;
  start: number;
  end: number;
  text: string;
}

export interface RenderOptions {
  cardId: string;
  title: string;
  inputPath: string;
  scriptFallback?: string;
  trimSilences: boolean;
  silenceDb: number; // e.g., -32
  minSilenceSec: number; // e.g., 0.35
  paddingSec: number; // e.g., 0.08
  aspectMode: "original" | "vertical-crop" | "vertical-blur";
  exportResolution?: ExportResolution;
  burnCaptions: boolean;
  captionStyle: "bold-yellow" | "creator-indigo" | "clean-white";
}

export interface RenderOutput {
  renderedVideoPath: string;
  srtPath?: string;
  premiereXmlPath: string;
  transcript: string;
  videoMeta: VideoMeta;
  segments: SpeechSegment[];
  stats: RenderStats;
}

function parseFrameRate(raw?: string): number {
  if (!raw) return 30;
  const parts = raw.split("/");
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (den > 0 && Number.isFinite(num / den)) return Math.round((num / den) * 100) / 100;
  }
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 30;
}

export async function probeVideo(filePath: string): Promise<VideoMeta> {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Video file not found: ${filePath}`);
  }
  const stat = fs.statSync(filePath);
  const { stdout } = await execTool(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration:stream=codec_type,width,height,r_frame_rate:stream_side_data=rotation:stream_tags=rotate",
      "-of",
      "json",
      filePath,
    ],
    { env: EXEC_ENV, timeout: 20_000 }
  );

  const parsed = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: {
      codec_type?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
      side_data_list?: { rotation?: number }[];
      tags?: { rotate?: string };
    }[];
  };

  const vStream = parsed.streams?.find((s) => s.codec_type === "video");
  const aStream = parsed.streams?.find((s) => s.codec_type === "audio");
  const duration = Number(parsed.format?.duration ?? 0);
  const rotation = vStream?.side_data_list?.find((data) => data.rotation !== undefined)?.rotation ??
    Number(vStream?.tags?.rotate ?? 0);
  const quarterTurn = Math.abs(rotation % 180) === 90;
  const width = vStream?.width ?? 1920;
  const height = vStream?.height ?? 1080;

  return {
    duration: Number.isFinite(duration) ? Number(duration.toFixed(3)) : 0,
    width: quarterTurn ? height : width,
    height: quarterTurn ? width : height,
    fps: parseFrameRate(vStream?.r_frame_rate),
    sizeBytes: stat.size,
    hasAudio: Boolean(aStream),
  };
}

export async function detectSpeechSegments(
  filePath: string,
  meta: VideoMeta,
  opts: { silenceDb: number; minSilenceSec: number; paddingSec: number }
): Promise<SpeechSegment[]> {
  if (!meta.hasAudio || meta.duration <= 0) {
    return [{ start: 0, end: Math.max(0.1, meta.duration) }];
  }

  const { stderr } = await execTool(
    "ffmpeg",
    [
      "-i",
      filePath,
      "-af",
      `silencedetect=noise=${opts.silenceDb}dB:d=${opts.minSilenceSec}`,
      "-f",
      "null",
      "-",
    ],
    { env: EXEC_ENV, timeout: 120_000, maxBuffer: 8 * 1024 * 1024 }
  );

  const silences: { start: number; end: number }[] = [];
  let currentStart: number | null = null;

  for (const line of stderr.split("\n")) {
    const startMatch = line.match(/silence_start:\s*([0-9.]+)/);
    if (startMatch) {
      currentStart = Number(startMatch[1]);
      continue;
    }
    const endMatch = line.match(/silence_end:\s*([0-9.]+)/);
    if (endMatch) {
      const endVal = Number(endMatch[1]);
      silences.push({ start: currentStart ?? 0, end: endVal });
      currentStart = null;
    }
  }
  if (currentStart !== null) {
    silences.push({ start: currentStart, end: meta.duration });
  }

  if (silences.length === 0) {
    return [{ start: 0, end: meta.duration }];
  }

  // Invert silences into speech segments, adding natural breathing padding
  const rawKept: SpeechSegment[] = [];
  let cursor = 0;
  for (const s of silences) {
    const segEnd = Math.min(meta.duration, s.start + opts.paddingSec);
    const segStart = Math.max(0, cursor - opts.paddingSec);
    if (segEnd - segStart >= 0.12) {
      rawKept.push({ start: Number(segStart.toFixed(3)), end: Number(segEnd.toFixed(3)) });
    }
    cursor = s.end;
  }
  if (meta.duration - cursor >= 0.12) {
    const tailStart = Math.max(0, cursor - opts.paddingSec);
    rawKept.push({
      start: Number(tailStart.toFixed(3)),
      end: Number(meta.duration.toFixed(3)),
    });
  }

  if (rawKept.length === 0) {
    // Fallback: audio was all quiet, keep original intact
    return [{ start: 0, end: meta.duration }];
  }

  // Merge overlapping or near-adjacent segments (< 0.08s gap)
  const merged: SpeechSegment[] = [rawKept[0]];
  for (let i = 1; i < rawKept.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = rawKept[i];
    if (curr.start <= prev.end + 0.08) {
      prev.end = Math.max(prev.end, curr.end);
    } else {
      merged.push({ ...curr });
    }
  }

  return merged;
}

function parseSrtTimestamp(ts: string): number {
  const match = ts.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  if (!match) return 0;
  return (
    Number(match[1]) * 3600 +
    Number(match[2]) * 60 +
    Number(match[3]) +
    Number(match[4]) / 1000
  );
}

function formatSrtTimestamp(sec: number): string {
  const clamped = Math.max(0, sec);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = Math.floor(clamped % 60);
  const ms = Math.round((clamped - Math.floor(clamped)) * 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(
    s
  ).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

export function parseSrt(srtText: string): CaptionCue[] {
  const blocks = srtText.trim().split(/\r?\n\r?\n/);
  const cues: CaptionCue[] = [];
  let idx = 0;

  for (const block of blocks) {
    const lines = block
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) continue;
    const timeLineIdx = lines.findIndex((l) => l.includes("-->"));
    if (timeLineIdx === -1) continue;
    const [startStr, endStr] = lines[timeLineIdx].split("-->");
    const text = lines
      .slice(timeLineIdx + 1)
      .join(" ")
      .replace(/\[[^\]]*\]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!text) continue;
    const start = parseSrtTimestamp(startStr);
    const end = parseSrtTimestamp(endStr);
    if (end > start) {
      cues.push({ index: idx++, start, end, text });
    }
  }
  return cues;
}

export function cuesToSrt(cues: CaptionCue[]): string {
  return cues
    .map(
      (c, i) =>
        `${i + 1}\n${formatSrtTimestamp(c.start)} --> ${formatSrtTimestamp(
          c.end
        )}\n${c.text}`
    )
    .join("\n\n");
}

function buildScriptFallbackCues(
  scriptText: string,
  duration: number
): CaptionCue[] {
  const cleaned = scriptText
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/[#*_>`]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || duration <= 0.3) return [];

  const words = cleaned.split(" ").filter(Boolean);
  const chunks: string[] = [];
  for (let i = 0; i < words.length; i += 4) {
    chunks.push(words.slice(i, i + 4).join(" "));
  }
  // Cap cues to reasonable density (~1 cue per 1.5s max)
  const maxCues = Math.max(1, Math.min(chunks.length, Math.floor(duration / 1.1)));
  const selected = chunks.slice(0, maxCues);
  const step = duration / selected.length;

  return selected.map((text, idx) => ({
    index: idx,
    start: Number((idx * step).toFixed(3)),
    end: Number(((idx + 1) * step - 0.04).toFixed(3)),
    text,
  }));
}

async function transcribeWithWhisper(
  videoPath: string,
  outPrefix: string
): Promise<{ cues: CaptionCue[]; transcript: string } | null> {
  const modelPath = WHISPER_MODEL_CANDIDATES.find((p) => fs.existsSync(p));
  if (!modelPath) return null;

  const wavPath = `${outPrefix}.16k.wav`;
  try {
    await execTool(
      "ffmpeg",
      [
        "-y",
        "-i",
        videoPath,
        "-vn",
        "-acodec",
        "pcm_s16le",
        "-ar",
        "16000",
        "-ac",
        "1",
        wavPath,
      ],
      { env: EXEC_ENV, timeout: 60_000 }
    );

    await execTool(
      "whisper-cli",
      [
        "-m",
        modelPath,
        "-osrt",
        "-ml",
        "28",
        "-sow",
        "-of",
        outPrefix,
        wavPath,
      ],
      { env: EXEC_ENV, timeout: 180_000, maxBuffer: 8 * 1024 * 1024 }
    );

    const srtFile = `${outPrefix}.srt`;
    if (!fs.existsSync(srtFile)) return null;
    const srtContent = fs.readFileSync(srtFile, "utf-8");
    const cues = parseSrt(srtContent);
    const transcript = cues.map((c) => c.text).join(" ").trim();
    if (cues.length === 0) return null;
    return { cues, transcript };
  } catch {
    return null;
  } finally {
    if (fs.existsSync(wavPath)) {
      try {
        fs.unlinkSync(wavPath);
      } catch {}
    }
  }
}

async function ensureCaptionBinary(): Promise<string> {
  const binPath = path.join(process.cwd(), "scripts", "render-captions");
  const srcPath = path.join(process.cwd(), "scripts", "render_captions.swift");
  if (fs.existsSync(binPath)) {
    const binStat = fs.statSync(binPath);
    const srcStat = fs.statSync(srcPath);
    if (binStat.mtimeMs >= srcStat.mtimeMs) {
      return binPath;
    }
  }
  await execTool("swiftc", ["-O", srcPath, "-o", binPath], {
    env: EXEC_ENV,
    timeout: 60_000,
  });
  return binPath;
}

async function burnCaptionsOntoVideo(
  inputVideo: string,
  outputVideo: string,
  cues: CaptionCue[],
  width: number,
  height: number,
  style: RenderOptions["captionStyle"],
  workDir: string
): Promise<void> {
  if (cues.length === 0) {
    fs.copyFileSync(inputVideo, outputVideo);
    return;
  }

  // Cap overlays to keep FFmpeg filtergraph lean and fast (up to 60 cues)
  const limitedCues = cues.slice(0, 60).map((c, i) => ({ ...c, index: i }));
  // The AppKit renderer only exists on macOS with Swift installed; elsewhere
  // FFmpeg's libass draws the same three styles from an ASS subtitle file.
  let binPath: string | null = null;
  if (process.platform === "darwin") {
    binPath = await ensureCaptionBinary().catch(() => null);
  }
  if (!binPath) {
    await burnCaptionsWithAss(inputVideo, outputVideo, limitedCues, width, height, style, workDir);
    return;
  }
  const pngDir = path.join(workDir, "caption_pngs");
  const jobPath = path.join(workDir, "caption_job.json");

  fs.writeFileSync(
    jobPath,
    JSON.stringify({
      width,
      height,
      style,
      outDir: pngDir,
      cues: limitedCues.map((c) => ({ index: c.index, text: c.text })),
    }),
    "utf-8"
  );

  await execTool(binPath, [jobPath], {
    env: EXEC_ENV,
    timeout: 60_000,
  });

  // Build FFmpeg overlay filtergraph
  const ffmpegArgs: string[] = ["-y", "-i", inputVideo];
  const filterParts: string[] = [];
  let prevLabel = "0:v";

  for (let i = 0; i < limitedCues.length; i++) {
    const cue = limitedCues[i];
    const pngPath = path.join(pngDir, `cue-${cue.index}.png`);
    ffmpegArgs.push("-i", pngPath);
    const inputIdx = i + 1;
    const nextLabel = i === limitedCues.length - 1 ? "vout" : `v${i}`;
    filterParts.push(
      `[${prevLabel}][${inputIdx}:v]overlay=0:0:enable='between(t,${cue.start.toFixed(
        3
      )},${cue.end.toFixed(3)})'[${nextLabel}]`
    );
    prevLabel = nextLabel;
  }

  ffmpegArgs.push(
    "-filter_complex",
    filterParts.join(";"),
    "-map",
    "[vout]",
    "-map",
    "0:a?",
    "-c:v",
    "libx264",
    "-preset",
    "fast",
    "-crf",
    "20",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "copy",
    "-movflags",
    "+faststart",
    outputVideo
  );

  await execTool("ffmpeg", ffmpegArgs, {
    env: EXEC_ENV,
    timeout: 45 * 60_000,
    maxBuffer: 8 * 1024 * 1024,
  });
}

function assTime(seconds: number): string {
  const cs = Math.max(0, Math.round(seconds * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const sec = Math.floor((cs % 6000) / 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`;
}

/** ASS subtitles matching the AppKit caption styles (bottom-centred, uppercase). */
export function buildAssSubtitles(
  cues: { start: number; end: number; text: string }[],
  width: number,
  height: number,
  style: RenderOptions["captionStyle"],
): string {
  const vertical = height > width;
  const fontSize = Math.round(vertical ? Math.max(46, width * 0.058) : Math.max(42, height * 0.056));
  const marginV = Math.round(vertical ? height * 0.19 : height * 0.1);
  const marginH = Math.round(width * 0.08);
  // Colours are &HAABBGGRR; AA is transparency (00 = opaque).
  const look =
    style === "creator-indigo"
      ? { primary: "&H00FFFFFF", outline: "&H14F26663", border: 3, outlineSize: 14, shadow: 0 }
      : style === "clean-white"
        ? { primary: "&H00FFFFFF", outline: "&H470D0D0D", border: 3, outlineSize: 14, shadow: 0 }
        : { primary: "&H001FDEFF", outline: "&H00000000", border: 1, outlineSize: 4, shadow: 3 };
  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Caption,Arial,${fontSize},${look.primary},&H000000FF,${look.outline},&H80000000,-1,0,0,0,100,100,0,0,${look.border},${look.outlineSize},${look.shadow},2,${marginH},${marginH},${marginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];
  const events = cues.map((cue) => {
    // Braces start ASS override tags and backslashes escapes: drop them.
    const text = cue.text.trim().toUpperCase().replace(/[{}\\]/g, "").replace(/\s*\r?\n\s*/g, "\\N");
    return `Dialogue: 0,${assTime(cue.start)},${assTime(cue.end)},Caption,,0,0,0,,${text}`;
  });
  return [...header, ...events, ""].join("\n");
}

async function burnCaptionsWithAss(
  inputVideo: string,
  outputVideo: string,
  cues: CaptionCue[],
  width: number,
  height: number,
  style: RenderOptions["captionStyle"],
  workDir: string,
): Promise<void> {
  fs.writeFileSync(path.join(workDir, "captions.ass"), buildAssSubtitles(cues, width, height, style), "utf-8");
  try {
    // Relative filename (cwd = workDir) avoids filtergraph escaping of
    // Windows drive letters and unusual characters in paths.
    await execTool(
      "ffmpeg",
      [
        "-y", "-i", inputVideo,
        "-vf", "subtitles=filename=captions.ass",
        "-map", "0:v", "-map", "0:a?",
        "-c:v", "libx264", "-preset", "fast", "-crf", "20", "-pix_fmt", "yuv420p",
        "-c:a", "copy", "-movflags", "+faststart",
        outputVideo,
      ],
      { cwd: workDir, env: EXEC_ENV, timeout: 45 * 60_000, maxBuffer: 8 * 1024 * 1024 },
    );
  } catch (err) {
    const stderr = String((err as { stderr?: unknown }).stderr ?? "");
    if (/No such filter: 'subtitles'|Filter not found/i.test(stderr)) {
      throw new Error("Your FFmpeg build has no subtitle support (libass). Install a full FFmpeg build to burn captions.");
    }
    throw err;
  }
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function generatePremiereProXml(params: {
  title: string;
  inputPath: string;
  meta: VideoMeta;
  segments: SpeechSegment[];
  outPath: string;
}): string {
  const { title, inputPath, meta, segments, outPath } = params;
  const timebase = Math.max(1, Math.round(meta.fps || 30));
  const totalSourceFrames = Math.max(1, Math.round(meta.duration * timebase));
  const fileUrl = `file://localhost${encodeURI(inputPath)}`;
  const clipName = path.basename(inputPath);
  const safeTitle = escapeXml(title || "Studio Rough Cut");

  let timelineCursor = 0;
  const videoClipItems: string[] = [];
  const audioClipItems: string[] = [];

  segments.forEach((seg, i) => {
    const inFrame = Math.max(0, Math.round(seg.start * timebase));
    const outFrame = Math.min(totalSourceFrames, Math.round(seg.end * timebase));
    const segFrames = Math.max(1, outFrame - inFrame);
    const startFrame = timelineCursor;
    const endFrame = timelineCursor + segFrames;
    timelineCursor = endFrame;

    const fileBlock =
      i === 0
        ? `
          <file id="file-1">
            <name>${escapeXml(clipName)}</name>
            <pathurl>${escapeXml(fileUrl)}</pathurl>
            <rate><timebase>${timebase}</timebase><ntsc>FALSE</ntsc></rate>
            <duration>${totalSourceFrames}</duration>
            <media>
              <video>
                <samplecharacteristics>
                  <width>${meta.width}</width>
                  <height>${meta.height}</height>
                </samplecharacteristics>
              </video>
              ${
                meta.hasAudio
                  ? `<audio><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics><channelcount>2</channelcount></audio>`
                  : ""
              }
            </media>
          </file>`
        : `<file id="file-1"/>`;

    videoClipItems.push(`
        <clipitem id="clipitem-v-${i + 1}">
          <name>${escapeXml(clipName)}</name>
          <enabled>TRUE</enabled>
          <duration>${totalSourceFrames}</duration>
          <rate><timebase>${timebase}</timebase><ntsc>FALSE</ntsc></rate>
          <start>${startFrame}</start>
          <end>${endFrame}</end>
          <in>${inFrame}</in>
          <out>${outFrame}</out>
          ${fileBlock}
          <link><linkclipref>clipitem-v-${i + 1}</linkclipref><mediatype>video</mediatype><trackindex>1</trackindex><clipindex>${i + 1}</clipindex></link>
          ${
            meta.hasAudio
              ? `<link><linkclipref>clipitem-a-${i + 1}</linkclipref><mediatype>audio</mediatype><trackindex>1</trackindex><clipindex>${i + 1}</clipindex></link>`
              : ""
          }
        </clipitem>`);

    if (meta.hasAudio) {
      audioClipItems.push(`
        <clipitem id="clipitem-a-${i + 1}">
          <name>${escapeXml(clipName)}</name>
          <enabled>TRUE</enabled>
          <duration>${totalSourceFrames}</duration>
          <rate><timebase>${timebase}</timebase><ntsc>FALSE</ntsc></rate>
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

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="5">
  <sequence id="sequence-1">
    <name>${safeTitle} (Studio Rough Cut)</name>
    <duration>${timelineCursor}</duration>
    <rate>
      <timebase>${timebase}</timebase>
      <ntsc>FALSE</ntsc>
    </rate>
    <media>
      <video>
        <format>
          <samplecharacteristics>
            <rate><timebase>${timebase}</timebase><ntsc>FALSE</ntsc></rate>
            <width>${meta.width}</width>
            <height>${meta.height}</height>
            <anamorphic>FALSE</anamorphic>
            <pixelaspectratio>square</pixelaspectratio>
            <fielddominance>none</fielddominance>
          </samplecharacteristics>
        </format>
        <track>${videoClipItems.join("")}
        </track>
      </video>
      ${
        meta.hasAudio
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
  </sequence>
</xmeml>
`;

  fs.writeFileSync(outPath, xml, "utf-8");
  return outPath;
}

export async function renderEditedVideo(
  opts: RenderOptions
): Promise<RenderOutput> {
  ensureMediaDirs();
  const safeId = opts.cardId.replace(/[^a-zA-Z0-9_-]/g, "") || "clip";
  const outputDir = fs.mkdtempSync(path.join(fs.realpathSync(RENDERS_DIR), `${safeId}-`));
  try {
    return await renderEditInDirectory(opts, outputDir);
  } catch (err) {
    try { fs.rmSync(outputDir, { recursive: true, force: true }); } catch {}
    throw err;
  }
}

async function renderEditInDirectory(opts: RenderOptions, outputDir: string): Promise<RenderOutput> {
  const meta = await probeVideo(opts.inputPath);

  const segments = opts.trimSilences
    ? await detectSpeechSegments(opts.inputPath, meta, {
        silenceDb: opts.silenceDb,
        minSilenceSec: opts.minSilenceSec,
        paddingSec: opts.paddingSec,
      })
    : [{ start: 0, end: meta.duration }];

  const workDir = path.join(outputDir, "work");
  fs.mkdirSync(workDir, { recursive: true });

  const baseCutPath = path.join(workDir, "base_cut.mp4");
  const finalVideoPath = path.join(outputDir, `${path.basename(outputDir)}-edited.mp4`);
  const srtOutPath = path.join(outputDir, "captions.srt");
  const xmlOutPath = path.join(outputDir, "premiere.xml");

  // Always export a real Premiere Pro XML referencing the full-res original footage
  generatePremiereProXml({
    title: opts.title,
    inputPath: opts.inputPath,
    meta,
    segments,
    outPath: xmlOutPath,
  });

  const preset = opts.exportResolution ?? defaultExportResolution;
  const dimensions = selectExportCanvas(preset, meta, opts.aspectMode !== "original");
  const { width: outWidth, height: outHeight } = dimensions;

  // Build FFmpeg cut + reframe filtergraph
  const filterParts: string[] = [];
  const concatInputs: string[] = [];

  segments.forEach((seg, i) => {
    filterParts.push(
      `[0:v]trim=start=${seg.start}:end=${seg.end},setpts=PTS-STARTPTS[v${i}]`
    );
    if (meta.hasAudio) {
      filterParts.push(
        `[0:a]atrim=start=${seg.start}:end=${seg.end},asetpts=PTS-STARTPTS[a${i}]`
      );
      concatInputs.push(`[v${i}][a${i}]`);
    } else {
      concatInputs.push(`[v${i}]`);
    }
  });

  if (segments.length > 1) {
    filterParts.push(
      `${concatInputs.join("")}concat=n=${segments.length}:v=1:a=${
        meta.hasAudio ? 1 : 0
      }[vcat]${meta.hasAudio ? "[acat]" : ""}`
    );
  } else {
    filterParts.push(`[v0]copy[vcat]`);
    if (meta.hasAudio) {
      filterParts.push(`[a0]acopy[acat]`);
    }
  }

  // Framing step
  if (opts.aspectMode === "vertical-crop") {
    filterParts.push(
      `[vcat]scale=${outWidth}:${outHeight}:force_original_aspect_ratio=increase,crop=${outWidth}:${outHeight},setsar=1[vfinal]`
    );
  } else if (opts.aspectMode === "vertical-blur") {
    filterParts.push(
      `[vcat]split=2[vbg][vfg]`,
      `[vbg]scale=${outWidth}:${outHeight}:force_original_aspect_ratio=increase,crop=${outWidth}:${outHeight},gblur=sigma=28[bgblur]`,
      `[vfg]scale=${outWidth}:${outHeight}:force_original_aspect_ratio=decrease:force_divisible_by=2[fgfit]`,
      `[bgblur][fgfit]overlay=(W-w)/2:(H-h)/2,setsar=1[vfinal]`
    );
  } else {
    filterParts.push(
      `[vcat]scale=${outWidth}:${outHeight}:force_original_aspect_ratio=decrease:force_divisible_by=2,` +
      `pad=${outWidth}:${outHeight}:(ow-iw)/2:(oh-ih)/2,setsar=1[vfinal]`
    );
  }

  const cutArgs = [
    "-y",
    "-i",
    opts.inputPath,
    "-filter_complex",
    filterParts.join(";"),
    "-map",
    "[vfinal]",
  ];
  if (meta.hasAudio) {
    cutArgs.push("-map", "[acat]");
  }
  cutArgs.push(
    "-c:v",
    "libx264",
    "-preset",
    "fast",
    "-crf",
    "20",
    "-pix_fmt",
    "yuv420p"
  );
  if (meta.hasAudio) {
    cutArgs.push("-c:a", "aac", "-b:a", "160k");
  }
  cutArgs.push("-movflags", "+faststart", baseCutPath);

  await execTool("ffmpeg", cutArgs, {
    env: EXEC_ENV,
    timeout: 45 * 60_000,
    maxBuffer: 8 * 1024 * 1024,
  });

  const editedMeta = await probeVideo(baseCutPath);

  // Transcribe the edited audio with local Whisper (100% synced to trimmed timeline)
  let cues: CaptionCue[] = [];
  let transcript = "";
  let transcriptionSource: RenderStats["transcriptionSource"] = "none";

  if (opts.burnCaptions || meta.hasAudio) {
    const whisperRes = meta.hasAudio
      ? await transcribeWithWhisper(baseCutPath, path.join(workDir, "whisper"))
      : null;

    if (whisperRes && whisperRes.cues.length > 0) {
      cues = whisperRes.cues;
      transcript = whisperRes.transcript;
      transcriptionSource = "whisper";
    } else if (opts.burnCaptions && opts.scriptFallback?.trim()) {
      cues = buildScriptFallbackCues(opts.scriptFallback, editedMeta.duration);
      transcript = opts.scriptFallback.trim();
      transcriptionSource = "script";
    }
  }

  let savedSrtPath: string | undefined;
  if (cues.length > 0) {
    fs.writeFileSync(srtOutPath, cuesToSrt(cues), "utf-8");
    savedSrtPath = srtOutPath;
  }

  // Burn captions if enabled & cues exist
  if (opts.burnCaptions && cues.length > 0) {
    await burnCaptionsOntoVideo(
      baseCutPath,
      finalVideoPath,
      cues,
      outWidth,
      outHeight,
      opts.captionStyle,
      workDir
    );
  } else {
    fs.copyFileSync(baseCutPath, finalVideoPath);
  }

  // Clean up temporary work directory
  try {
    fs.rmSync(workDir, { recursive: true, force: true });
  } catch {}

  const renderedDuration = await verifyRenderedVideo(finalVideoPath, outputDir, EXEC_ENV, undefined, undefined, dimensions);
  const removedSeconds = Math.max(
    0,
    Number((meta.duration - renderedDuration).toFixed(2))
  );

  return {
    renderedVideoPath: finalVideoPath,
    srtPath: savedSrtPath,
    premiereXmlPath: xmlOutPath,
    transcript,
    videoMeta: meta,
    segments,
    stats: {
      originalDuration: meta.duration,
      editedDuration: renderedDuration,
      removedSeconds,
      segmentsKept: segments.length,
      aspectMode: opts.aspectMode,
      captionsBurned: opts.burnCaptions && cues.length > 0,
      captionCount: cues.length,
      transcriptionSource,
      renderedAt: new Date().toISOString(),
    },
  };
}
