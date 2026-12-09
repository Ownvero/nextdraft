import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const EXTENDED_PATH = [
  "/opt/homebrew/bin",
  "/usr/local/bin",
  process.env.HOME ? `${process.env.HOME}/.local/bin` : "",
  process.env.PATH || "",
]
  .filter(Boolean)
  .join(":");

export interface VideoInspectionResult {
  source: string;
  cached?: boolean;
  title: string;
  channel: string;
  views: number | null;
  likes: number | null;
  durationSec: number;
  resolution: string;
  aspect: string;
  description: string;
  hookGridPath: string | null;
  hookTimestampsSec: number[];
  storyGridPath: string | null;
  storyTimestampsSec: number[];
  pacing: {
    analyzedWindowSec: number;
    sceneCuts: number;
    cutsPerMinute: number;
    avgShotLengthSec: number;
    firstCutSec: number | null;
    silencePercent: number;
    meanVolumeDb: number | null;
    maxVolumeDb: number | null;
  };
  transcript: string;
}

export function extractVideoUrlsFromText(text: string): string[] {
  const matches =
    text.match(
      /https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?v=[^\s]+|shorts\/[^\s]+)|youtu\.be\/[^\s]+|instagram\.com\/(?:reel|reels|p)\/[^\s]+|tiktok\.com\/@[^\s]+\/video\/[^\s]+|vm\.tiktok\.com\/[^\s]+)/gi
    ) || [];
  return Array.from(new Set(matches.map((u) => u.replace(/[),.;]+$/, ""))));
}

export async function inspectVideoUrl(
  url: string
): Promise<{
  data: VideoInspectionResult;
  imagePaths: string[];
  promptBlock: string;
} | null> {
  const scriptPath = path.join(process.cwd(), "scripts", "inspect_video.py");
  try {
    const { stdout } = await execFileAsync("python3", [scriptPath, url], {
      env: { ...process.env, PATH: EXTENDED_PATH },
      timeout: 110_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    const data = JSON.parse(stdout.trim()) as VideoInspectionResult & {
      error?: string;
    };
    if (data.error) return null;

    const imagePaths = [data.hookGridPath, data.storyGridPath].filter(
      (p): p is string => Boolean(p)
    );

    const p = data.pacing;
    const promptBlock = [
      `\n\n---\n# FULL VISUAL + AUDIO + TRANSCRIPT VIDEO INSPECTION`,
      `Video: "${data.title}" by ${data.channel}`,
      `Stats: ${data.views !== null ? `${data.views.toLocaleString()} views` : "views n/a"}${
        data.likes !== null ? ` | ${data.likes.toLocaleString()} likes` : ""
      } | Duration: ${data.durationSec}s | Format: ${data.resolution} (${data.aspect})`,
      `Editing & Audio Pacing (analyzed ${p.analyzedWindowSec}s): ${p.sceneCuts} visual cuts (${p.cutsPerMinute} cuts/min, avg shot ${p.avgShotLengthSec}s, first cut at ${
        p.firstCutSec !== null ? `${p.firstCutSec}s` : "none"
      }) | Dead-air/silence: ${p.silencePercent}% | Audio loudness: mean ${
        p.meanVolumeDb !== null ? `${p.meanVolumeDb} dB` : "n/a"
      }, peak ${p.maxVolumeDb !== null ? `${p.maxVolumeDb} dB` : "n/a"}`,
      data.hookGridPath
        ? `Visual Storyboard 1 (Hook 0–6s, 3x2 grid at ${data.hookTimestampsSec.join("s, ")}s): ${data.hookGridPath}`
        : "",
      data.storyGridPath
        ? `Visual Storyboard 2 (Full Story Progression, 3x3 grid at ${data.storyTimestampsSec.join("s, ")}s): ${data.storyGridPath}`
        : "",
      data.transcript
        ? `\nTimestamped Spoken Transcript (what they actually said):\n"""\n${data.transcript.slice(0, 3600)}\n"""`
        : "\n(No speech detected or transcript unavailable)",
      `IMPORTANT: Inspect BOTH visual storyboard images (hook frames + full story beats) alongside the pacing numbers and spoken transcript so you analyze WHY this video worked visually (framing, expressions, text, cuts, B-roll), audibly (pacing, silence, energy), AND verbally (hook, storytelling structure, payoff).`,
    ]
      .filter(Boolean)
      .join("\n");

    return { data, imagePaths, promptBlock };
  } catch {
    return null;
  }
}
