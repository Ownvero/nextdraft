import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  BRIEF_SCHEMA,
  BRIEF_VERSION,
  briefDecisions,
  briefPreferences,
  briefRevisions,
  objectiveOf,
  startsUnticked,
  type BriefContent,
  type BriefMedia,
  type BriefTimeline,
  type EditingBrief,
} from "./editing-brief";
import { expandMediaPaths, resolveTimeline } from "./project-export";
import { createSecretScrubber } from "./redact";
import { makeId, readDb, updateDb } from "./store";
import type { DatabaseState, VideoJob, VideoMeta } from "./types";
import { probeVideo } from "./video-engine";

export class HandoffError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "HandoffError";
  }
}

const hash = (value: unknown) => crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
const round = (n: number) => Math.round(n * 1000) / 1000;

function findJob(db: DatabaseState, jobId: unknown, cardId?: unknown): VideoJob {
  const job = db.videoJobs.find((j) => j.id === jobId);
  if (!job || (cardId !== undefined && job.cardId !== cardId)) throw new HandoffError("Video job not found for this project.", 404);
  if (job.status === "running") throw new HandoffError("Cutter is still working on this video. Hand it off when it has finished.", 409);
  if (!job.outputVideoPath || !fs.existsSync(job.outputVideoPath)) {
    throw new HandoffError("There is no finished cut to hand off yet.");
  }
  return job;
}

async function readCut(job: VideoJob, footage: string[]) {
  const cut = await resolveTimeline({ primaryVideoPath: job.outputVideoPath!, extraFootagePaths: footage, workDir: job.workDir });
  const media: BriefMedia[] = [];
  const add = (file: string, role: BriefMedia["role"], meta: VideoMeta) => {
    const known = media.find((m) => m.path === file);
    if (known) return known.id;
    const id = `media-${media.length + 1}`;
    media.push({
      id, path: file, name: path.basename(file), role,
      sizeBytes: fs.statSync(file).size,
      durationSec: round(meta.duration),
      ...(meta.width ? { width: meta.width, height: meta.height, fps: round(meta.fps) } : {}),
    });
    return id;
  };

  const fromCutter = cut.segments.length > 0;
  const source = add(cut.primary.filePath, fromCutter ? "source" : "finished-cut", cut.primary.meta);
  const end = cut.primary.meta.duration;
  const kept = (fromCutter ? cut.segments : [{ start: 0, end }])
    .map((s) => ({ start: Math.max(0, s.start), end: Math.min(end, s.end) }))
    .filter((s) => s.end > s.start);
  let at = 0;
  const clips = kept.map((s) => {
    const clip = { media: source, sourceIn: round(s.start), sourceOut: round(s.end), timelineIn: round(at), timelineOut: round(at + s.end - s.start) };
    at += s.end - s.start;
    return clip;
  });
  // Clips can be out of order, so look for what no clip uses rather than for gaps between neighbours.
  const removed: BriefTimeline["removed"] = [];
  if (fromCutter) {
    let covered = 0;
    let timelineAt = 0;
    for (const clip of [...clips].sort((a, b) => a.sourceIn - b.sourceIn)) {
      if (clip.sourceIn - covered >= 0.08) {
        removed.push({ media: source, sourceIn: round(covered), sourceOut: clip.sourceIn, timelineAt: clip.timelineIn });
      }
      covered = Math.max(covered, clip.sourceOut);
      timelineAt = clip.timelineOut;
    }
    if (end - covered >= 0.08) removed.push({ media: source, sourceIn: round(covered), sourceOut: round(end), timelineAt });
  }
  const timeline: BriefTimeline = {
    basis: fromCutter ? "cutter" : "finished-cut",
    fps: round(cut.primary.meta.fps),
    width: cut.primary.meta.width,
    height: cut.primary.meta.height,
    durationSec: round(at),
    clips,
    removed,
    graphics: cut.overlays.map((o) => ({ media: add(o.filePath, "graphics", o.meta), label: o.label, timelineIn: round(o.startSec), durationSec: round(Math.min(o.durationSec, Math.max(0, at - o.startSec))) })),
    music: await Promise.all(cut.music.map(async (m) => ({
      media: add(m.filePath, "music", await probeVideo(m.filePath)),
      label: m.label, timelineIn: round(m.startSec), durationSec: round(Math.min(m.durationSec, Math.max(0, at - m.startSec))),
      gainDb: m.gainDb, fadeIn: m.fadeIn, fadeOut: m.fadeOut,
    }))),
  };
  if (cut.renderedVideo !== cut.primary.filePath) add(cut.renderedVideo, "finished-cut", cut.renderedMeta);
  const missing: string[] = [];
  for (const file of footage) if (!fs.existsSync(file)) missing.push(path.basename(file));
  for (const file of expandMediaPaths(footage, new Set(media.map((m) => m.path)))) {
    try {
      add(file, "extra", await probeVideo(file));
    } catch {
      missing.push(path.basename(file));
    }
  }

  const limits: string[] = [];
  if (fromCutter) {
    const shape = (m: VideoMeta) => (m.height ? m.width / m.height : 0);
    if (Math.abs(shape(cut.renderedMeta) - shape(cut.primary.meta)) > 0.02) {
      limits.push(`Cutter reframed the picture to ${cut.renderedMeta.width}x${cut.renderedMeta.height}. The timeline keeps the source framing of ${cut.primary.meta.width}x${cut.primary.meta.height}.`);
    }
    limits.push("Zooms, crops, colour and sound treatment that Cutter rendered into the finished cut are not rebuilt as editable effects. Compare with the finished cut, which is included.");
  } else {
    limits.push("Cutter left no record of its cuts, so the timeline holds the finished cut as one clip.");
  }
  if (missing.length) limits.push(`Could not read: ${missing.join(", ")}.`);
  return { timeline, media, limits };
}

const footageOf = (db: DatabaseState, job: VideoJob) => {
  const card = db.cards.find((c) => c.id === job.cardId);
  return [...new Set([...(job.footagePaths ?? []), ...(card?.footagePath ? [card.footagePath] : [])])];
};

/** Everything a brief could contain, before the creator has chosen. Nothing is saved. */
export async function draftBrief(jobId: unknown, cardId?: unknown) {
  const before = readDb();
  const job = findJob(before, jobId, cardId);
  const cut = await readCut(job, footageOf(before, job));
  const db = readDb();
  const now = findJob(db, jobId, cardId);
  if (now.version !== job.version || now.outputVideoPath !== job.outputVideoPath) throw new HandoffError("The cut changed. Open the handoff again.", 409);
  const card = db.cards.find((c) => c.id === job.cardId);
  const preferences = briefPreferences(db.memories ?? [], job.cardId ?? "");
  const scrub = createSecretScrubber(db.settings);
  const content: BriefContent = JSON.parse(JSON.stringify({
    project: { id: job.cardId ?? job.id, title: card?.title ?? job.title, objective: objectiveOf(card) },
    cut: { jobId: job.id, version: job.outputVersion ?? job.version, summary: job.summary },
    preferences,
    decisions: briefDecisions(db.messages, job, preferences),
    revisions: briefRevisions(job),
    ...cut,
  } satisfies BriefContent), (key, value) =>
    typeof value === "string" && ["title", "objective", "summary", "text", "request", "label"].includes(key) ? scrub(value) : value);
  return {
    content,
    untick: [...content.preferences, ...content.decisions].filter((i, _, all) => startsUnticked(i, all)).map((i) => i.id),
    draftHash: hash(content),
    cutFingerprint: hash({ job: job.id, output: job.outputVideoPath, version: job.outputVersion ?? job.version, timeline: cut.timeline, media: cut.media }),
  };
}

/** Save what the creator approved. Fails if anything they were shown has changed since. */
export async function approveBrief(input: { jobId?: unknown; cardId?: unknown; draftHash?: unknown; include?: unknown; note?: unknown }) {
  const draft = await draftBrief(input.jobId, input.cardId);
  if (input.draftHash !== draft.draftHash) {
    throw new HandoffError("Something in this brief changed while you were reviewing it. Check it again before approving.", 409);
  }
  const include = new Set(Array.isArray(input.include) ? input.include : []);
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 2000) : "";
  const content: BriefContent = {
    ...draft.content,
    preferences: draft.content.preferences.filter((i) => include.has(i.id)),
    decisions: draft.content.decisions.filter((i) => include.has(i.id)),
    ...(note ? { note } : {}),
  };
  const now = new Date().toISOString();
  return updateDb((db) => {
    const brief: EditingBrief = {
      schema: BRIEF_SCHEMA,
      version: BRIEF_VERSION,
      id: makeId("brief"),
      createdAt: now,
      approvedAt: now,
      approvedBy: db.settings.profile?.creatorName?.trim() || "Creator",
      cutFingerprint: draft.cutFingerprint,
      contentHash: hash(content),
      ...content,
    };
    db.editingBriefs = [brief, ...(db.editingBriefs ?? [])].slice(0, 100);
    return brief;
  })!;
}

/** The approved brief, if it still describes the current cut and nobody has changed it. */
export async function approvedBrief(briefId: unknown): Promise<EditingBrief> {
  const brief = readDb().editingBriefs?.find((b) => b.id === briefId);
  if (!brief) throw new HandoffError("Review and approve the editing brief first.", 409);
  const { schema, version, id: _id, createdAt: _c, approvedAt: _a, approvedBy: _b, contentHash, cutFingerprint, ...content } = brief;
  if (schema !== BRIEF_SCHEMA || version !== BRIEF_VERSION || hash(content) !== contentHash) {
    throw new HandoffError("This editing brief is no longer valid. Review it again.", 409);
  }
  const draft = await draftBrief(brief.cut.jobId);
  if (draft.cutFingerprint !== cutFingerprint) {
    throw new HandoffError("The cut changed after you approved this brief. Review it again.", 409);
  }
  return brief;
}
