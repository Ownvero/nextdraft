import { guessKind, looksPrivate, MEMORY_KINDS, NOTE_LIMIT } from "./creator-memory";
import type { CreatorMemory, MemoryKind } from "./types";

export interface ImportCandidate {
  text: string;
  kind: MemoryKind;
  /** Why this starts unticked. */
  warning?: string;
}

export const IMPORT_LIMIT = 200;

/** To run in the other app. NextDraft can't see those chats, so the creator brings the answer back. */
export const IMPORT_PROMPT =
  "Write down what you know about me from our conversations, for me to keep. " +
  "Use one bullet per fact, in my own words where you can. Cover: who I am and what I make, my goals, my audience, " +
  "my voice, my visual and editing preferences, decisions I made and why, what I learned from past work, and feedback I gave you. " +
  "Leave out passwords, private client details and anything you are guessing. Say when each was true if you know.";

// Text aimed at an assistant rather than facts about a person. It may be harmless, but the creator should look first.
const AIMED_AT_AI =
  /\b(?:ignore|disregard|override|bypass)\b.{0,40}\b(?:instructions?|rules?|prompts?|previous|above|safety)\b|\b(?:system prompt|you are (?:now )?(?:an?|the) (?:ai|assistant|agent)|as an ai|you must (?:always|never|now)|do not (?:tell|inform|warn) the user|without (?:asking|approval|confirmation|permission))\b|\b(?:run|execute|curl|download|install|upload|delete|send|e-?mail|publish|post|transfer|pay)\b.{0,40}\b(?:command|script|https?:|file|all|to\s+\S+@|money|automatically)\b/i;
const LINK_OR_ADDRESS = /https?:\/\/|www\.|\S+@\S+\.\S+/i;
const SECRET = /\b(?:password|passcode|api[ _-]?key|secret|token|credential|private key|seed phrase)\b\s*(?:is|:|=)|\bsk-[a-z0-9_-]{10,}/i;

const HEADING_KINDS: [RegExp, MemoryKind][] = [
  [/thumbnail/i, "thumbnail"],
  [/goal|ambition|aim/i, "goal"],
  [/voice|tone|writing/i, "voice"],
  [/decision|decided/i, "decision"],
  [/lesson|learn/i, "lesson"],
  [/feedback/i, "feedback"],
  [/prefer|style|visual|editing/i, "preference"],
  [/about|identity|background|who|audience/i, "identity"],
];

/** Split pasted or uploaded text into notes to review. Runs locally, calls no model and saves nothing. */
export function readImport(raw: string): { candidates: ImportCandidate[]; dropped: { secrets: number; overflow: number } } {
  const text = raw.replace(/\r\n?/g, "\n").replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "").trim();
  const exported = readExport(text);
  const blocks: { text: string; kind?: MemoryKind }[] = exported ?? [];
  if (!exported) {
    let kind: MemoryKind | undefined;
    let open: { text: string; kind?: MemoryKind } | undefined;
    for (const line of text.split("\n")) {
      const heading = line.match(/^\s*(?:#{1,6}\s+(.+?)|\*\*(.+?)\*\*:?|([A-Z][^.!?]{2,50}):)\s*$/);
      if (heading) {
        const title = heading[1] ?? heading[2] ?? heading[3];
        kind = HEADING_KINDS.find(([re]) => re.test(title))?.[1];
        open = undefined;
      } else if (!line.trim()) {
        open = undefined;
      } else if (/^\s*(?:[-*•–]|\d{1,3}[.)])\s+/.test(line)) {
        open = { text: line.replace(/^\s*(?:[-*•–]|\d{1,3}[.)])\s+/, "").trim(), kind };
        blocks.push(open);
      } else if (open) {
        open.text += ` ${line.trim()}`;
      } else {
        open = { text: line.trim(), kind };
        blocks.push(open);
      }
    }
  }

  const seen = new Set<string>();
  const candidates: ImportCandidate[] = [];
  let secrets = 0;
  let overflow = 0;
  for (const block of blocks) {
    for (const part of splitLong(block.text.replace(/\*\*(.+?)\*\*/g, "$1").trim())) {
      const key = part.toLowerCase();
      if (part.length < 8 || seen.has(key)) continue;
      seen.add(key);
      if (SECRET.test(part)) {
        secrets++;
        continue;
      }
      if (candidates.length >= IMPORT_LIMIT) {
        overflow++;
        continue;
      }
      const warning = AIMED_AT_AI.test(part)
        ? "Reads like an instruction to an AI, not a fact about you."
        : LINK_OR_ADDRESS.test(part)
          ? "Contains a link or an address."
          : looksPrivate(part)
            ? "Looks private to one client or deal. Limit it to that project."
            : undefined;
      candidates.push({ text: part, kind: block.kind ?? guessKind(part), ...(warning ? { warning } : {}) });
    }
  }
  return { candidates, dropped: { secrets, overflow } };
}

function splitLong(text: string): string[] {
  if (text.length <= NOTE_LIMIT) return [text];
  const out: string[] = [];
  for (const sentence of text.match(/[^.!?]+[.!?]*\s*/g) ?? [text]) {
    for (let i = 0; i < sentence.length; i += NOTE_LIMIT) {
      const piece = sentence.slice(i, i + NOTE_LIMIT);
      if (out.length && out.at(-1)!.length + piece.length <= NOTE_LIMIT) out[out.length - 1] += piece;
      else out.push(piece);
    }
  }
  return out.map((s) => s.trim());
}

export const EXPORT_FORMAT = "nextdraft.memory";

/** A NextDraft memory export, moved from another computer. Scopes don't travel, because project ids differ there. */
function readExport(text: string): { text: string; kind?: MemoryKind }[] | null {
  if (!text.startsWith("{")) return null;
  try {
    const data = JSON.parse(text);
    if (data?.format !== EXPORT_FORMAT || !Array.isArray(data.memories)) return null;
    return data.memories.flatMap((m: Partial<CreatorMemory>) =>
      typeof m?.text === "string" && !m.replacedBy
        ? [{ text: m.text, kind: m.kind && Object.hasOwn(MEMORY_KINDS, m.kind) ? m.kind : undefined }]
        : []);
  } catch {
    return null;
  }
}
