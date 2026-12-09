import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { callLlm } from "./llm";
import { inspectVideoUrl } from "./video-inspector";
import {
  addCard,
  readBrainFiles,
  readDb,
  readPersona,
  readSkill,
  writeDb,
} from "./store";
import type { ContentCard, RankedHook } from "./types";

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

const WHISPER_MODEL_CANDIDATES = [
  process.env.HOME
    ? path.join(
        process.env.HOME,
        ".cache/hyperframes/whisper/models/ggml-small.en.bin"
      )
    : "",
  process.env.HOME
    ? path.join(process.env.HOME, ".cache/whisper/ggml-small.en.bin")
    : "",
  process.env.HOME
    ? path.join(process.env.HOME, ".cache/whisper/ggml-base.en.bin")
    : "",
].filter(Boolean);

export interface ExtractedUrlVideo {
  title: string;
  channel: string;
  views: number | null;
  durationSec: number | null;
  description: string;
  transcript: string;
}

export async function extractVideoTranscriptFromUrl(
  url: string
): Promise<ExtractedUrlVideo> {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "creator-hq-url-"));
  try {
    // 1. Fetch metadata via yt-dlp
    const { stdout: metaOut } = await execFileAsync(
      "yt-dlp",
      ["--dump-json", "--no-warnings", "--no-playlist", url],
      { env: EXEC_ENV, timeout: 30_000, maxBuffer: 6 * 1024 * 1024 }
    );
    const meta = JSON.parse(metaOut) as {
      title?: string;
      channel?: string;
      uploader?: string;
      view_count?: number;
      duration?: number;
      description?: string;
    };

    // 2. Download audio track & transcribe locally with whisper-cli ($0.00)
    let transcript = "";
    const modelPath = WHISPER_MODEL_CANDIDATES.find((p) => fs.existsSync(p));
    if (modelPath) {
      const audioTemplate = path.join(workDir, "audio.%(ext)s");
      await execFileAsync(
        "yt-dlp",
        [
          "-f",
          "bestaudio/best",
          "--no-warnings",
          "--no-playlist",
          "-o",
          audioTemplate,
          url,
        ],
        { env: EXEC_ENV, timeout: 60_000 }
      );

      const audioFile = fs
        .readdirSync(workDir)
        .find((f) => f.startsWith("audio."));

      if (audioFile) {
        const wavPath = path.join(workDir, "audio_16k.wav");
        await execFileAsync(
          "ffmpeg",
          [
            "-y",
            "-i",
            path.join(workDir, audioFile),
            "-t",
            "180", // cap at 3 min so Shorts/Reels/intros stay fast
            "-ar",
            "16000",
            "-ac",
            "1",
            "-c:a",
            "pcm_s16le",
            wavPath,
          ],
          { env: EXEC_ENV, timeout: 45_000 }
        );

        const { stdout: whisperOut } = await execFileAsync(
          "whisper-cli",
          ["-m", modelPath, "-nt", wavPath],
          { env: EXEC_ENV, timeout: 120_000, maxBuffer: 4 * 1024 * 1024 }
        );
        transcript = whisperOut.replace(/\s+/g, " ").trim();
      }
    }

    return {
      title: meta.title || "Reference Video",
      channel: meta.channel || meta.uploader || "Creator",
      views: typeof meta.view_count === "number" ? meta.view_count : null,
      durationSec: typeof meta.duration === "number" ? meta.duration : null,
      description: (meta.description || "").slice(0, 600),
      transcript,
    };
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {}
  }
}

function getBrainText(names: string[]): string {
  const files = readBrainFiles().filter((f) => names.includes(f.name));
  if (!files.length) return "";
  return (
    "\n\n---\n# BRAND BRAIN\n" +
    files.map((f) => `## ${f.filename}\n${f.content}`).join("\n\n")
  );
}

function extractJsonObject<T>(raw: string): T | null {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function saveCardPatch(cardId: string, patch: Partial<ContentCard>): ContentCard {
  const db = readDb();
  const idx = db.cards.findIndex((c) => c.id === cardId);
  if (idx === -1) throw new Error("Content card not found");
  db.cards[idx] = {
    ...db.cards[idx],
    ...patch,
    id: db.cards[idx].id,
    updatedAt: new Date().toISOString(),
  };
  writeDb(db);
  return db.cards[idx];
}

export async function runFormatTeardown(params: {
  cardId?: string;
  referenceUrl?: string;
  yourTopic?: string;
  manualTranscript?: string;
}): Promise<{ card: ContentCard; extracted?: ExtractedUrlVideo; model: string }> {
  let extracted: ExtractedUrlVideo | undefined;
  let referenceTranscript = params.manualTranscript?.trim() || "";
  let visualInspectionBlock = "";
  let visualImagePaths: string[] = [];
  const refUrl = params.referenceUrl?.trim() || "";

  if (refUrl && !referenceTranscript) {
    // Prefer full Visual + Audio + Transcript inspection (cached, compact 2-JPEG storyboard)
    const inspected = await inspectVideoUrl(refUrl);
    if (inspected) {
      extracted = {
        title: inspected.data.title,
        channel: inspected.data.channel,
        views: inspected.data.views,
        durationSec: inspected.data.durationSec,
        description: inspected.data.description,
        transcript: inspected.data.transcript,
      };
      referenceTranscript = inspected.data.transcript || inspected.data.description;
      visualInspectionBlock = inspected.promptBlock;
      visualImagePaths = inspected.imagePaths;
    } else {
      extracted = await extractVideoTranscriptFromUrl(refUrl);
      referenceTranscript = extracted.transcript || extracted.description;
    }
  }

  let cardId = params.cardId;
  if (!cardId) {
    const newCard = addCard({
      title:
        params.yourTopic?.trim() ||
        (extracted ? `Format Inspired By: ${extracted.title.slice(0, 50)}` : "Viral Format Teardown"),
      hook: "",
      platforms: ["instagram", "youtube", "tiktok"],
      stage: "idea",
      researchNotes: "",
      script: "",
      footagePath: "",
      editNotes: "",
    });
    cardId = newCard.id;
  }

  const db = readDb();
  const card = db.cards.find((c) => c.id === cardId);
  if (!card) throw new Error("Card not found");

  const skill = readSkill("format-teardown");
  const systemPrompt = `Current Date: ${new Date().toISOString().slice(0, 10)}\n\n${skill}${getBrainText(
    ["voice", "audience"]
  )}`;

  const userPrompt = [
    `My Video Topic / Angle: ${params.yourTopic?.trim() || card.title}`,
    refUrl ? `Reference URL: ${refUrl}` : "",
    visualInspectionBlock
      ? visualInspectionBlock
      : [
          extracted
            ? `Reference Meta: "${extracted.title}" by ${extracted.channel} (${
                extracted.views !== null ? `${extracted.views.toLocaleString()} views` : "views n/a"
              }, ${extracted.durationSec ?? "?"}s)`
            : "",
          referenceTranscript
            ? `Reference Spoken Transcript:\n"""\n${referenceTranscript.slice(0, 3000)}\n"""`
            : "No transcript provided - design the optimal viral short-form beat blueprint for my topic.",
        ]
          .filter(Boolean)
          .join("\n\n"),
  ]
    .filter(Boolean)
    .join("\n\n");

  const llmRes = await callLlm({
    agent: "researcher",
    systemPrompt,
    userPrompt,
    maxTokens: 1400,
    imagePaths: visualImagePaths.length > 0 ? visualImagePaths : undefined,
  });

  const updated = saveCardPatch(cardId, {
    title: params.yourTopic?.trim() || card.title,
    referenceUrl: refUrl || card.referenceUrl,
    referenceTranscript: referenceTranscript || card.referenceTranscript,
    formatBreakdown: llmRes.text,
    researchNotes: llmRes.text,
  });

  return {
    card: updated,
    extracted,
    model: `${llmRes.provider}/${llmRes.model}`,
  };
}

export async function runHookRanker(params: {
  cardId: string;
  topicOverride?: string;
}): Promise<{ card: ContentCard; hooks: RankedHook[]; model: string }> {
  const db = readDb();
  const card = db.cards.find((c) => c.id === params.cardId);
  if (!card) throw new Error("Card not found");

  const skill = readSkill("hook-ranker");
  const systemPrompt = `${skill}${getBrainText(["voice", "audience"])}`;
  const userPrompt = [
    `Video Topic: ${params.topicOverride?.trim() || card.title}`,
    card.formatBreakdown
      ? `Winning Format Blueprint:\n${card.formatBreakdown.slice(0, 1800)}`
      : card.researchNotes
      ? `Research Notes:\n${card.researchNotes.slice(0, 1200)}`
      : "",
    "Generate 10 ranked hooks in valid JSON now.",
  ]
    .filter(Boolean)
    .join("\n\n");

  const llmRes = await callLlm({
    agent: "scriptwriter",
    systemPrompt,
    userPrompt,
    maxTokens: 1400,
  });

  const parsed = extractJsonObject<{ hooks?: RankedHook[] }>(llmRes.text);
  let hooks: RankedHook[] = [];

  if (parsed?.hooks && Array.isArray(parsed.hooks) && parsed.hooks.length > 0) {
    hooks = parsed.hooks.slice(0, 10).map((h, i) => ({
      rank: Number(h.rank) || i + 1,
      archetype: String(h.archetype || "Hook"),
      hook: String(h.hook || "").trim(),
      why: String(h.why || "").trim(),
    }));
  } else {
    // Graceful line fallback if model returned numbered lines
    const lines = llmRes.text
      .split("\n")
      .map((l) => l.replace(/^\d+[\).\-\s]+/, "").trim())
      .filter((l) => l.length > 8)
      .slice(0, 10);
    hooks = lines.map((line, i) => ({
      rank: i + 1,
      archetype: "Ranked Opener",
      hook: line,
      why: "High-curiosity opening line tailored to your niche.",
    }));
  }

  const updated = saveCardPatch(card.id, {
    rankedHooks: hooks,
    hook: hooks[0]?.hook || card.hook,
  });

  return {
    card: updated,
    hooks,
    model: `${llmRes.provider}/${llmRes.model}`,
  };
}

export async function runScriptFromHook(params: {
  cardId: string;
  selectedHook: string;
  durationSec?: number;
}): Promise<{ card: ContentCard; model: string }> {
  const db = readDb();
  const card = db.cards.find((c) => c.id === params.cardId);
  if (!card) throw new Error("Card not found");

  const persona = readPersona("scriptwriter");
  const systemPrompt = `${persona}${getBrainText(["voice", "audience"])}`;
  const targetDur = params.durationSec ?? 45;

  const userPrompt = [
    `Write a film-ready ${targetDur}-second vertical video script (YouTube Shorts / Instagram Reels / TikTok).`,
    `Video Topic: ${card.title}`,
    `OPEN WITH THIS EXACT HOOK: "${params.selectedHook}"`,
    card.formatBreakdown
      ? `Follow this proven beat-by-beat format structure (COPY THE FORMAT/PACING ONLY, NEVER THE ORIGINAL WORDS):\n${card.formatBreakdown.slice(
          0,
          1800
        )}`
      : "",
    "Include timestamped [VISUAL] cues, spoken lines in my voice, and a crisp CTA at the end.",
  ]
    .filter(Boolean)
    .join("\n\n");

  const llmRes = await callLlm({
    agent: "scriptwriter",
    systemPrompt,
    userPrompt,
    maxTokens: 1600,
  });

  const updated = saveCardPatch(card.id, {
    hook: params.selectedHook,
    script: llmRes.text,
    stage: card.stage === "idea" ? "scripting" : card.stage,
  });

  return {
    card: updated,
    model: `${llmRes.provider}/${llmRes.model}`,
  };
}

export async function runEngagementPack(params: {
  cardId: string;
  ctaKeyword?: string;
}): Promise<{ card: ContentCard; model: string }> {
  const db = readDb();
  const card = db.cards.find((c) => c.id === params.cardId);
  if (!card) throw new Error("Card not found");

  const skill = readSkill("caption-dm-pack");
  const systemPrompt = `${skill}${getBrainText(["voice", "audience"])}`;
  const userPrompt = [
    `Video Title: ${card.title}`,
    `Hook: ${card.hook}`,
    params.ctaKeyword?.trim()
      ? `Comment Trigger Keyword: "${params.ctaKeyword.trim()}"`
      : "",
    `Script:\n${(card.script || card.researchNotes || card.title).slice(0, 2200)}`,
    "Return ONLY the valid JSON pack.",
  ]
    .filter(Boolean)
    .join("\n\n");

  const llmRes = await callLlm({
    agent: "scriptwriter",
    systemPrompt,
    userPrompt,
    maxTokens: 1200,
  });

  const parsed = extractJsonObject<{
    publishTitle?: string;
    publishCaption?: string;
    firstComment?: string;
    commentReplies?: string | string[];
    dmTemplate?: string;
  }>(llmRes.text);

  const commentRepliesStr = Array.isArray(parsed?.commentReplies)
    ? parsed.commentReplies.map((r, i) => `${i + 1}. ${r}`).join("\n")
    : String(parsed?.commentReplies || "");

  const updated = saveCardPatch(card.id, {
    publishTitle: parsed?.publishTitle || card.title,
    publishCaption: parsed?.publishCaption || llmRes.text,
    firstComment: parsed?.firstComment || "",
    commentReplies: commentRepliesStr,
    dmTemplate: parsed?.dmTemplate || "",
  });

  return {
    card: updated,
    model: `${llmRes.provider}/${llmRes.model}`,
  };
}
