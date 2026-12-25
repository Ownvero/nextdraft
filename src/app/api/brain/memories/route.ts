import { NextResponse } from "next/server";
import { AGENT_NAMES } from "@/lib/conversation";
import { guessKind, MEMORY_KINDS, NOTE_COUNT_LIMIT, NOTE_LIMIT } from "@/lib/creator-memory";
import { EXPORT_FORMAT, IMPORT_LIMIT } from "@/lib/memory-import";
import { makeId, readDb, updateDb } from "@/lib/store";
import { scrubSecretsFromText } from "@/lib/redact";
import type { AgentRole, CreatorMemory, DatabaseState, MemoryKind } from "@/lib/types";

const ACTIONS = ["save", "forget", "dismiss", "import", "reset", "forget-summary"];

/** Check the parts of a note that say who may see it. Returns an error to show, or the clean fields. */
function readScope(db: DatabaseState, body: Partial<CreatorMemory>, previous?: CreatorMemory): string | Partial<CreatorMemory> {
  const scope = body.scope ?? previous?.scope ?? "global";
  if (scope === "global") return { scope };
  if (scope === "project") {
    const cardId = body.cardId ?? previous?.cardId;
    // A note may outlive its project, but a new one needs a real one.
    if (!cardId || (!db.cards.some((c) => c.id === cardId) && cardId !== previous?.cardId)) return "Choose which project this belongs to.";
    return { scope, cardId };
  }
  if (scope === "agent") {
    const agent = body.agent ?? previous?.agent;
    if (!agent || !Object.hasOwn(AGENT_NAMES, agent)) return "Choose which agent this is for.";
    return { scope, agent: agent as AgentRole };
  }
  return "Unknown memory scope.";
}

const readKind = (kind: unknown, text: string): MemoryKind =>
  typeof kind === "string" && Object.hasOwn(MEMORY_KINDS, kind) ? (kind as MemoryKind) : guessKind(text);

const sameNote = (a: Partial<CreatorMemory>, b: Partial<CreatorMemory>) =>
  a.text?.toLowerCase() === b.text?.toLowerCase() && (a.scope ?? "global") === (b.scope ?? "global") &&
  a.cardId === b.cardId && a.agent === b.agent;

function inReset(note: CreatorMemory, body: { scope?: string; cardId?: string; agent?: string }) {
  if (body.scope === "all") return true;
  return (note.scope ?? "global") === body.scope &&
    (body.scope !== "project" || !body.cardId || note.cardId === body.cardId) &&
    (body.scope !== "agent" || !body.agent || note.agent === body.agent);
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!body || !ACTIONS.includes(body.action)) {
    return NextResponse.json({ error: "Unknown memory action." }, { status: 400 });
  }
  const { action, id, sourceId } = body;
  let error = "";
  let changed = 1;
  const saved = updateDb((db) => {
    const notes = db.memories ?? [];

    if (action === "forget-summary") {
      db.summaries = (db.summaries ?? []).filter((s) => s.threadId !== body.threadId);
      return true;
    }
    if (action === "reset") {
      const going = notes.filter((n) => inReset(n, body));
      if (!["all", "global", "project", "agent"].includes(body.scope)) {
        error = "Choose what to reset.";
        return;
      }
      // The screen said how many notes would go. If that's no longer true, ask again.
      if (going.length !== body.expected) {
        error = "Your memory changed. Check what will be removed and try again.";
        return;
      }
      const ids = new Set(going.map((n) => n.id));
      db.memories = notes.filter((n) => !ids.has(n.id));
      if (body.scope === "all") db.summaries = [];
      // Otherwise every forgotten note would come straight back as a suggestion.
      const sources = going.flatMap((n) => (n.sourceId ? [n.sourceId] : []));
      db.dismissedSuggestions = [...new Set([...(db.dismissedSuggestions ?? []), ...sources])].slice(-500);
      changed = going.length;
      return true;
    }
    if (action === "import") {
      const items: unknown[] = Array.isArray(body.items) ? body.items : [];
      const importedFrom = typeof body.importedFrom === "string" ? body.importedFrom.replace(/\s+/g, " ").trim().slice(0, 80) : "";
      if (!items.length || items.length > IMPORT_LIMIT) {
        error = `Choose between 1 and ${IMPORT_LIMIT} notes to import.`;
        return;
      }
      if (!importedFrom) {
        error = "Say where this came from, so you can tell later.";
        return;
      }
      const scope = readScope(db, body);
      if (typeof scope === "string") {
        error = scope;
        return;
      }
      const now = new Date().toISOString();
      const added: CreatorMemory[] = [];
      for (const item of items as { text?: unknown; kind?: unknown }[]) {
        const text = typeof item?.text === "string" ? item.text.trim() : "";
        const note = { text, ...scope };
        if (!text || text.length > NOTE_LIMIT || scrubSecretsFromText(text, db.settings) !== text) {
          error = "One of these notes is empty, too long or contains a credential. Untick it and try again.";
          return;
        }
        if ([...notes, ...added].some((n) => sameNote(n, note))) continue;
        added.push({ id: makeId("memory"), ...note, kind: readKind(item.kind, text), importedFrom, createdAt: now, updatedAt: now });
      }
      if (notes.length + added.length > NOTE_COUNT_LIMIT) {
        error = `That would go over ${NOTE_COUNT_LIMIT} saved notes. Forget some first.`;
        return;
      }
      changed = added.length;
      db.memories = [...added, ...notes];
      return true;
    }

    const existing = notes.find((note) => note.id === id);
    if ((id !== undefined || action === "forget") && !existing) {
      error = "This memory no longer exists.";
      return;
    }
    if (existing && body.updatedAt !== existing.updatedAt) {
      error = "This memory changed. Reopen it to review the latest version.";
      return;
    }
    if (
      (sourceId !== undefined || action === "dismiss") &&
      sourceId !== existing?.sourceId &&
      !db.messages.some((m) => m.id === sourceId)
    ) {
      error = "Source message no longer exists.";
      return;
    }
    const others = notes.filter((note) => note.id !== id);
    if (action === "save") {
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!text || text.length > NOTE_LIMIT) {
        error = `Keep each memory within ${NOTE_LIMIT.toLocaleString("en")} characters.`;
        return;
      }
      if (others.length >= NOTE_COUNT_LIMIT) {
        error = `You have ${NOTE_COUNT_LIMIT} saved notes, which is the limit. Forget some first.`;
        return;
      }
      if (scrubSecretsFromText(text, db.settings) !== text) {
        error = "Remove sensitive credentials or private links before saving.";
        return;
      }
      const scope = readScope(db, body, existing);
      if (typeof scope === "string") {
        error = scope;
        return;
      }
      if (others.some((n) => !n.replacedBy && sameNote(n, { text, ...scope }))) {
        error = "This memory is already saved.";
        return;
      }
      const replaced = body.replaces === undefined ? undefined : others.find((n) => n.id === body.replaces);
      if (body.replaces !== undefined && !replaced) {
        error = "The note this replaces no longer exists.";
        return;
      }
      const now = new Date().toISOString();
      const note: CreatorMemory = {
        id: existing?.id ?? makeId("memory"),
        text,
        kind: readKind(body.kind ?? existing?.kind, text),
        ...scope,
        sourceId: existing?.sourceId ?? sourceId,
        ...(existing?.importedFrom ? { importedFrom: existing.importedFrom } : {}),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      db.memories = [note, ...others.map((n) => (n === replaced ? { ...n, replacedBy: note.id } : n))];
    } else {
      // Forgetting a correction must not quietly bring back what it corrected.
      if (action === "forget") db.memories = others;
      const ignore = existing?.sourceId ?? sourceId;
      if (ignore)
        db.dismissedSuggestions = [...new Set([...(db.dismissedSuggestions ?? []), ignore])].slice(-500);
    }
    return true;
  });
  return saved ? NextResponse.json({ ok: true, changed }) : NextResponse.json({ error }, { status: 400 });
}

/** Download every saved note, as JSON to keep or move, or as Markdown to read. */
export async function GET(request: Request) {
  const db = readDb();
  const notes = db.memories ?? [];
  const titles = new Map(db.cards.map((c) => [c.id, c.title]));
  const sources = new Map(db.messages.map((m) => [m.id, m]));
  const stamp = new Date().toISOString();
  const where = (n: CreatorMemory) =>
    n.scope === "project" ? titles.get(n.cardId!) ?? "Deleted project" : n.scope === "agent" ? AGENT_NAMES[n.agent!] : "Everywhere";
  const markdown = new URL(request.url).searchParams.get("format") === "md";
  const groups = new Map<string, CreatorMemory[]>();
  for (const n of notes) groups.set(where(n), [...(groups.get(where(n)) ?? []), n]);
  const content = markdown
    ? `# NextDraft memory\n\nExported ${stamp.slice(0, 10)}. ${notes.length} notes.\n` +
      [...groups]
        .map(([title, group]) => `\n## ${title}\n` + group.map((n) =>
          `- ${n.text.replace(/\s*\n\s*/g, " ")} (${[
            MEMORY_KINDS[n.kind ?? guessKind(n.text)], n.updatedAt.slice(0, 10),
            n.importedFrom && `imported from ${n.importedFrom}`, n.replacedBy && "replaced by a newer note",
          ].filter(Boolean).join(", ")})`).join("\n"))
        .join("\n") + "\n"
    : JSON.stringify({
        format: EXPORT_FORMAT, version: 1, exportedAt: stamp,
        memories: notes.map((n) => ({
          ...n,
          project: n.scope === "project" ? where(n) : undefined,
          saidOn: n.sourceId ? sources.get(n.sourceId)?.createdAt : undefined,
        })),
        summaries: (db.summaries ?? []).map((s) => ({ ...s, project: titles.get(s.threadId) ?? "General conversation" })),
      }, null, 2);
  return new NextResponse(content, {
    headers: {
      "Content-Type": markdown ? "text/markdown; charset=utf-8" : "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="nextdraft-memory-${stamp.slice(0, 10)}.${markdown ? "md" : "json"}"`,
      "Cache-Control": "no-store",
    },
  });
}
