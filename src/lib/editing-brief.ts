import { settlesSomething } from "./conversation";
import { likelyReplaced, looksPrivate } from "./creator-memory";
import type { ContentCard, CreatorMemory, ChatMessage, VideoJob } from "./types";

/** The name and version another editor checks before reading the file. Raise the version when a field changes meaning. */
export const BRIEF_SCHEMA = "nextdraft.editing-brief";
export const BRIEF_VERSION = 1;

export interface BriefItem {
  id: string;
  text: string;
  /** Where this came from, so an editor can tell a standing rule from a passing remark. */
  source: { type: "saved-note" | "project-chat"; id: string; scope?: "global" | "project" | "agent"; date: string };
}

export interface BriefMedia {
  id: string;
  path: string;
  name: string;
  role: "source" | "graphics" | "music" | "finished-cut" | "extra";
  sizeBytes: number;
  durationSec: number;
  width?: number;
  height?: number;
  fps?: number;
}

export interface BriefTimeline {
  /** "cutter" when Cutter recorded its cuts. "finished-cut" when only the rendered video is known. */
  basis: "cutter" | "finished-cut";
  fps: number;
  width: number;
  height: number;
  durationSec: number;
  clips: { media: string; sourceIn: number; sourceOut: number; timelineIn: number; timelineOut: number }[];
  removed: { media: string; sourceIn: number; sourceOut: number; timelineAt: number }[];
  graphics: { media: string; label: string; timelineIn: number; durationSec: number }[];
  music: { media: string; label: string; timelineIn: number; durationSec: number; gainDb: number; fadeIn: number; fadeOut: number }[];
}

export interface BriefContent {
  project: { id: string; title: string; objective?: string };
  cut: { jobId: string; version: number; summary?: string };
  preferences: BriefItem[];
  decisions: BriefItem[];
  /** Every change asked for, oldest first. The original request is version 1. */
  revisions: { version: number; request: string; date: string }[];
  timeline: BriefTimeline;
  media: BriefMedia[];
  /** What this handoff cannot carry. */
  limits: string[];
  /** Added by the creator while reviewing. */
  note?: string;
}

export interface EditingBrief extends BriefContent {
  schema: typeof BRIEF_SCHEMA;
  version: typeof BRIEF_VERSION;
  id: string;
  createdAt: string;
  approvedAt: string;
  approvedBy: string;
  /** SHA-256 of the content above it, so a changed file can be noticed. */
  contentHash: string;
  /** Identifies the cut that was approved. A newer cut needs a new review. */
  cutFingerprint: string;
}

const ABOUT_EDITING =
  /\b(?:edit\w*|cuts?|cutting|trim\w*|pac(?:e|ing)|captions?|subtitles?|zoom\w*|music|audio|sound|volume|b-roll|broll|transitions?|colou?r|grade|font|text|graphics?|overlays?|intro|outro|ending|opening|hook|aspect|vertical|square|landscape|shots?|footage|screen recording|silence|pauses?|export|resolution|4k|1080p?)\b/i;

export function briefPreferences(notes: CreatorMemory[], cardId: string): BriefItem[] {
  return notes
    .filter((n) => !n.replacedBy)
    .filter((n) =>
      n.scope === "project" ? n.cardId === cardId :
      n.scope === "agent" ? n.agent === "editor" :
      ABOUT_EDITING.test(n.text))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 40)
    .map((n) => ({
      id: n.id,
      text: n.text,
      source: { type: "saved-note", id: n.id, scope: n.scope ?? "global", date: n.updatedAt },
    }));
}

export function briefDecisions(messages: ChatMessage[], job: VideoJob, saved: BriefItem[]): BriefItem[] {
  const requests = new Set([job.prompt, ...(job.revisions ?? []).map((r) => r.request), job.revisionBrief]);
  const known = new Set(saved.map((item) => item.text.toLowerCase()));
  return messages
    .filter((m) => m.cardId === job.cardId && m.sender === "user" && !requests.has(m.content) &&
      m.content.length <= 600 && settlesSomething(m.content) && ABOUT_EDITING.test(m.content) &&
      !known.has(m.content.toLowerCase()))
    .slice(-12)
    .map((m) => ({ id: m.id, text: m.content.trim(), source: { type: "project-chat", id: m.id, date: m.createdAt } }));
}

export function briefRevisions(job: VideoJob): BriefContent["revisions"] {
  const later = job.revisions?.length
    ? job.revisions.map((r) => ({ version: r.version, request: r.request, date: r.at }))
    // Cuts made before every request was kept only remember the last one.
    : job.revisionBrief ? [{ version: job.version, request: job.revisionBrief, date: job.updatedAt }] : [];
  return [{ version: 1, request: job.prompt, date: job.createdAt }, ...later];
}

export const objectiveOf = (card: ContentCard | undefined) => card?.strategyBrief?.text || card?.hook || undefined;

/**
 * Money, embargoes and contracts start unticked: an editor rarely needs them, and the file can be passed on.
 * So does a rule that a newer one seems to update, because an editor can't follow both.
 */
export function startsUnticked(item: BriefItem, all: BriefItem[]): boolean {
  // Everything here is an editing rule, whatever kind of note it was saved as.
  const note = (i: BriefItem) => ({ id: i.id, text: i.text, updatedAt: i.source.date, kind: "preference" as const });
  return looksPrivate(item.text) ||
    all.some((other) => other.source.date > item.source.date && Boolean(likelyReplaced(note(other), [note(item)])));
}

const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

/** Notes to show on the timeline. A request that names a time sits there; the rest sit at the start. */
export function briefMarkers(brief: BriefContent): { atSec: number; name: string; comment: string }[] {
  const markers = [];
  const standing = [
    brief.project.objective && `Aim: ${brief.project.objective}`,
    ...brief.preferences.map((p) => `Preference: ${p.text}`),
    ...brief.decisions.map((d) => `Decided: ${d.text}`),
    brief.note && `Note: ${brief.note}`,
  ].filter(Boolean);
  if (standing.length) markers.push({ atSec: 0, name: "Editing brief", comment: standing.join("\n") });
  for (const revision of brief.revisions) {
    if (revision.version === 1) continue;
    const times = [...revision.request.matchAll(/\b(\d{1,2}):([0-5]\d)\b/g)]
      .map((m) => Number(m[1]) * 60 + Number(m[2]))
      .filter((sec) => sec < brief.timeline.durationSec);
    const comment = times.length
      ? `${revision.request}\n(Times are from the cut before v${revision.version}.)`
      : revision.request;
    for (const atSec of times.length ? [...new Set(times)] : [0]) {
      markers.push({ atSec, name: `v${revision.version} request`, comment });
    }
  }
  return markers;
}

export function briefMarkdown(brief: EditingBrief): string {
  const name = new Map(brief.media.map((m) => [m.id, m.name]));
  const list = (items: string[], none: string) => (items.length ? items.map((i) => `- ${i.replace(/\s*\n\s*/g, " ")}`).join("\n") : none);
  const { timeline } = brief;
  return `# Editing brief: ${brief.project.title}

Approved ${brief.approvedAt.slice(0, 16).replace("T", " ")} UTC by ${brief.approvedBy}. Cut v${brief.cut.version}. Format ${brief.schema} ${brief.version}.
${brief.project.objective ? `\n**Aim:** ${brief.project.objective}\n` : ""}${brief.note ? `\n**Note:** ${brief.note}\n` : ""}
## Editing preferences
${list(brief.preferences.map((p) => `${p.text} (saved ${p.source.date.slice(0, 10)}${p.source.scope === "project" ? ", this project only" : ""})`), "None included.")}

## Decisions made in this project
${list(brief.decisions.map((d) => `${d.text} (${d.source.date.slice(0, 10)})`), "None included.")}

## What was asked for, in order
${brief.revisions.map((r) => `${r.version}. **v${r.version}, ${r.date.slice(0, 10)}:** ${r.request.replace(/\s*\n\s*/g, " ")}`).join("\n")}
${brief.cut.summary ? `\n## What Cutter did in v${brief.cut.version}\n${brief.cut.summary}\n` : ""}
## Timeline
${clock(timeline.durationSec)} at ${timeline.fps} fps, ${timeline.width}x${timeline.height}. ${timeline.clips.length} clip${timeline.clips.length === 1 ? "" : "s"}, ${timeline.removed.length} removed section${timeline.removed.length === 1 ? "" : "s"}.
${timeline.removed.length ? `\nRemoved from the source:\n${list(timeline.removed.map((r) => `${name.get(r.media)} ${clock(r.sourceIn)} to ${clock(r.sourceOut)} (${(r.sourceOut - r.sourceIn).toFixed(1)}s), at ${clock(r.timelineAt)} in the cut`), "")}\n` : ""}
## Media
${list(brief.media.map((m) => `${m.name} (${m.role}): ${m.path}`), "None.")}

## Not carried over
${list(brief.limits, "Nothing known.")}
`;
}
