"use client";

import { useEffect, useRef, useState } from "react";
import { Brain, Download, Plus, Upload } from "lucide-react";
import type { AgentRole, ChatMessage, ContentCard, CreatorMemory, MemoryKind, MemoryScope, ThreadSummary } from "@/lib/types";
import { AGENT_NAMES } from "@/lib/conversation";
import {
  guessKind,
  likelyReplaced,
  looksPrivate,
  memoryDraft,
  memorySuggestions,
  MEMORY_KINDS,
  NOTE_COUNT_LIMIT,
  NOTE_LIMIT,
} from "@/lib/creator-memory";
import { IMPORT_PROMPT, type ImportCandidate } from "@/lib/memory-import";
import { STRATEGY_THREAD } from "@/lib/threads";

export type MemoryDraft = Partial<CreatorMemory> & { text: string };
const cta =
  "hud-cta inline-flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-40";
const secondary = "px-2 py-1 text-xs font-medium text-secondary hover:text-primary disabled:opacity-40";
const field =
  "rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2 py-1.5 text-xs text-primary";
const dialogStyle =
  "m-auto max-h-[88vh] overflow-y-auto rounded-2xl border border-[var(--color-border)] bg-[var(--color-background-surface)] p-5 text-primary shadow-xl backdrop:bg-black/40";

async function changeMemory(body: Record<string, unknown>): Promise<number> {
  const res = await fetch("/api/brain/memories", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || "Could not update memory.");
  return json.changed ?? 1;
}

const messageOf = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

function useModal() {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return ref;
}

const projectName = (cards: ContentCard[], id?: string) => cards.find((c) => c.id === id)?.title ?? "Deleted project";

function whoUses(note: Partial<CreatorMemory>, cards: ContentCard[]) {
  if (note.scope === "project") return `Only ${projectName(cards, note.cardId)}`;
  if (note.scope === "agent") return `Only ${AGENT_NAMES[note.agent!]}`;
  return "Everywhere";
}

function whereFrom(note: Partial<CreatorMemory>, messages: ChatMessage[], cards: ContentCard[]) {
  if (note.importedFrom) return `Imported from ${note.importedFrom}`;
  if (!note.sourceId) return "Written by you";
  const source = messages.find((m) => m.id === note.sourceId);
  if (!source) return "From a chat that was cleared";
  const place = source.cardId === STRATEGY_THREAD ? "your Director chat" : projectName(cards, source.cardId);
  const speaker = source.sender === "user" ? "" : `${AGENT_NAMES[source.sender]}'s reply in `;
  return `From ${speaker}${place}, ${source.createdAt.slice(0, 10)}`;
}

function ScopePicker({
  value,
  cards,
  onChange,
}: {
  value: Partial<CreatorMemory>;
  cards: ContentCard[];
  onChange: (scope: Pick<Partial<CreatorMemory>, "scope" | "cardId" | "agent">) => void;
}) {
  const scope = value.scope ?? "global";
  return (
    <>
      <select
        aria-label="Who can use this"
        className={field}
        value={scope}
        onChange={(e) => {
          const next = e.target.value as MemoryScope;
          onChange({
            scope: next,
            cardId: next === "project" ? value.cardId ?? cards[0]?.id : undefined,
            agent: next === "agent" ? value.agent ?? "chief" : undefined,
          });
        }}
      >
        <option value="global">Use everywhere</option>
        <option value="project" disabled={!cards.length}>Only one project</option>
        <option value="agent">Only one agent</option>
      </select>
      {scope === "project" && (
        <select aria-label="Project" className={`${field} max-w-52`} value={value.cardId}
          onChange={(e) => onChange({ scope, cardId: e.target.value })}>
          {value.cardId && !cards.some((c) => c.id === value.cardId) && <option value={value.cardId}>Deleted project</option>}
          {cards.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
      )}
      {scope === "agent" && (
        <select aria-label="Agent" className={field} value={value.agent}
          onChange={(e) => onChange({ scope, agent: e.target.value as AgentRole })}>
          {Object.entries(AGENT_NAMES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      )}
    </>
  );
}

export function MemoryDialog({
  draft: initial,
  notes,
  cards,
  messages,
  close,
  refresh,
}: {
  draft: MemoryDraft;
  notes: CreatorMemory[];
  cards: ContentCard[];
  messages: ChatMessage[];
  close: () => void;
  refresh: () => Promise<void>;
}) {
  const ref = useModal();
  const [draft, setDraft] = useState(initial);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const kind = draft.kind ?? guessKind(draft.text);
  const older = draft.text.trim() ? likelyReplaced({ ...draft, kind }, notes) : undefined;
  async function submit(forget = false) {
    if (forget && !window.confirm("Forget this note? No agent will see it again. Your conversations stay as they are.")) return;
    setBusy(true);
    try {
      await changeMemory(forget
        ? { action: "forget", id: draft.id, updatedAt: draft.updatedAt }
        : {
            action: "save", id: draft.id, updatedAt: draft.updatedAt, sourceId: draft.sourceId,
            text: draft.text, kind, scope: draft.scope ?? "global", cardId: draft.cardId, agent: draft.agent,
            ...(replace && older ? { replaces: older.id } : {}),
          });
      await refresh();
      close();
    } catch (e) {
      setError(messageOf(e, "Could not save changes."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog aria-labelledby="memory-heading" ref={ref} onCancel={close} className={`${dialogStyle} w-[min(92vw,34rem)]`}>
      <h2 id="memory-heading" className="flex items-center gap-2 text-sm font-semibold">
        <Brain size={16} /> {draft.id ? "Edit memory" : "Remember this"}
      </h2>
      <p className="my-3 text-xs leading-relaxed text-secondary">
        Your agents see this in later chats, and it goes to the AI you chose with each message. Leave out passwords.
      </p>
      <textarea
        aria-label="Memory"
        rows={5}
        value={draft.text}
        onChange={(e) => setDraft({ ...draft, text: e.target.value })}
        placeholder="For example: I prefer white captions in sentence case."
        className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3 text-sm"
      />
      <p className="mt-1 text-right text-xs text-secondary">
        {draft.text.length} / {NOTE_LIMIT}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Type" className={field} value={kind}
          onChange={(e) => setDraft({ ...draft, kind: e.target.value as MemoryKind })}>
          {Object.entries(MEMORY_KINDS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <ScopePicker value={draft} cards={cards} onChange={(scope) => setDraft({ ...draft, cardId: undefined, agent: undefined, ...scope })} />
      </div>
      {looksPrivate(draft.text) && draft.scope !== "project" && (
        <p className="mt-3 text-xs text-[var(--color-text-warning)]">
          This looks private to one client or deal. Limit it to one project to keep it out of your other work.
        </p>
      )}
      {older && (
        <label className="mt-3 flex items-start gap-2 rounded-lg bg-[var(--color-background-muted)] p-2 text-xs">
          <input type="checkbox" className="mt-0.5" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
          <span>Replace the older note: “{older.text}” ({older.updatedAt.slice(0, 10)})</span>
        </label>
      )}
      <p className="mt-3 text-[11px] text-secondary">{whereFrom(draft, messages, cards)}</p>
      {error && <p role="alert" className="mt-2 text-xs text-[var(--color-text-error)]">{error}</p>}
      <div className="mt-4 flex items-center justify-end gap-2">
        {draft.id && (
          <button disabled={busy} onClick={() => submit(true)} className={secondary + " mr-auto"}>
            Forget
          </button>
        )}
        <button disabled={busy} onClick={close} className={secondary}>
          Cancel
        </button>
        <button disabled={busy || !draft.text.trim() || draft.text.length > NOTE_LIMIT} onClick={() => submit()} className={cta}>
          Save memory
        </button>
      </div>
    </dialog>
  );
}

/** Offered under a message that states something worth keeping. Nothing is saved until the creator reviews it. */
export function MemorySuggestion({
  message, notes, dismissed, edit, refresh,
}: {
  message: ChatMessage;
  notes: CreatorMemory[];
  dismissed: string[];
  edit: (draft: MemoryDraft) => void;
  refresh: () => Promise<void>;
}) {
  const [suggestion] = memorySuggestions([message], notes, dismissed, 1);
  if (!suggestion) return null;
  return (
    <div className="mt-1 flex max-w-[88%] flex-wrap items-center gap-1 rounded-lg border border-dashed border-[var(--color-border)] px-2 py-1 text-[11px] text-secondary">
      <span className="min-w-0">Remember “{suggestion.text}”?</span>
      <button type="button" className="font-semibold text-primary" onClick={() => edit(memoryDraft(suggestion.text, message))}>Review</button>
      <button type="button" className="hover:text-primary" onClick={() => {
        changeMemory({ action: "dismiss", sourceId: message.id }).then(refresh, () => {});
      }}>Dismiss</button>
    </div>
  );
}

function ImportDialog({ cards, close, refresh, onToast }: {
  cards: ContentCard[]; close: () => void; refresh: () => Promise<void>; onToast: (msg: string) => void;
}) {
  const ref = useModal();
  const [text, setText] = useState("");
  const [from, setFrom] = useState("");
  const [target, setTarget] = useState<Partial<CreatorMemory>>({ scope: "global" });
  const [found, setFound] = useState<(ImportCandidate & { on: boolean })[] | null>(null);
  const [dropped, setDropped] = useState({ secrets: 0, overflow: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function read(init: RequestInit, query = "") {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/brain/memories/import${query}`, { method: "POST", ...init });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not read that.");
      if (!json.candidates.length) throw new Error("No notes found in that text.");
      setFound(json.candidates.map((c: ImportCandidate) => ({ ...c, on: !c.warning })));
      setDropped(json.dropped);
    } catch (e) {
      setError(messageOf(e, "Could not read that."));
    } finally {
      setBusy(false);
    }
  }
  async function save() {
    setBusy(true);
    setError("");
    try {
      const count = await changeMemory({
        action: "import", importedFrom: from, ...target,
        items: found!.filter((c) => c.on).map(({ text, kind }) => ({ text, kind })),
      });
      await refresh();
      onToast(`Added ${count} note${count === 1 ? "" : "s"}`);
      close();
    } catch (e) {
      setError(messageOf(e, "Could not import these notes."));
    } finally {
      setBusy(false);
    }
  }
  const chosen = found?.filter((c) => c.on).length ?? 0;
  return (
    <dialog aria-labelledby="import-heading" ref={ref} onCancel={close} className={`${dialogStyle} w-[min(94vw,44rem)] text-xs`}>
      <h2 id="import-heading" className="text-sm font-semibold">Bring notes from another AI</h2>
      {!found ? (
        <>
          <p className="my-3 leading-relaxed text-secondary">
            NextDraft can’t see your ChatGPT or Claude chats, even when you are signed in to them. Copy the prompt below into
            the other app, then paste its answer here or choose a file. The text is read on this computer and nothing is saved until you pick.
          </p>
          <div className="mb-3 rounded-lg bg-[var(--color-background-muted)] p-3">
            <p>{IMPORT_PROMPT}</p>
            <button type="button" className={`${secondary} mt-1 pl-0`} onClick={() => {
              navigator.clipboard.writeText(IMPORT_PROMPT).then(() => onToast("Copied"), () => onToast("Could not copy. Select the text instead."));
            }}>Copy prompt</button>
          </div>
          <textarea aria-label="Text to import" rows={8} value={text} onChange={(e) => setText(e.target.value)}
            placeholder="Paste the summary here"
            className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3 text-sm" />
          <label className="mt-2 block">
            <span className="mr-2 text-secondary">Or a file (MD, TXT, Word, PDF, or a NextDraft export):</span>
            <input type="file" accept=".md,.txt,.docx,.pdf,.json" disabled={busy} onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (!from) setFrom(file.name);
              void read({ headers: { "Content-Type": "application/octet-stream" }, body: file }, `?filename=${encodeURIComponent(file.name)}`);
            }} />
          </label>
        </>
      ) : (
        <>
          <p className="my-3 text-secondary">
            Tick what is true and still useful.
            {dropped.secrets > 0 && ` ${dropped.secrets} left out because they look like passwords or keys.`}
            {dropped.overflow > 0 && ` ${dropped.overflow} more didn't fit. Import them separately.`}
          </p>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <input aria-label="Where this came from" className={`${field} w-48`} value={from} onChange={(e) => setFrom(e.target.value)} placeholder="Came from, e.g. ChatGPT" />
            <ScopePicker value={target} cards={cards} onChange={setTarget} />
          </div>
          <ul className="max-h-[42vh] space-y-2 overflow-y-auto pr-1">
            {found.map((c, i) => (
              <li key={i} className="flex items-start gap-2 border-t border-[var(--color-border)] pt-2">
                <input type="checkbox" aria-label={`Import: ${c.text.slice(0, 60)}`} className="mt-0.5" checked={c.on}
                  onChange={(e) => setFound(found.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} />
                <div className="min-w-0 flex-1">
                  <p className="break-words">{c.text}</p>
                  <p className={c.warning ? "text-[var(--color-text-warning)]" : "text-secondary"}>{MEMORY_KINDS[c.kind]}{c.warning && `. ${c.warning}`}</p>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {error && <p role="alert" className="mt-2 text-[var(--color-text-error)]">{error}</p>}
      <div className="mt-4 flex items-center justify-end gap-2">
        {found && <button disabled={busy} onClick={() => setFound(null)} className={secondary + " mr-auto"}>Back</button>}
        <button disabled={busy} onClick={close} className={secondary}>Cancel</button>
        {found
          ? <button disabled={busy || !chosen || !from.trim()} onClick={save} className={cta}>Save {chosen} note{chosen === 1 ? "" : "s"}</button>
          : <button disabled={busy || !text.trim()} className={cta} onClick={() =>
              read({ headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) })}>Review notes</button>}
      </div>
    </dialog>
  );
}

export function MemoryPanel({
  notes,
  messages,
  cards,
  summaries,
  dismissed,
  edit,
  refresh,
  onToast,
}: {
  notes: CreatorMemory[];
  messages: ChatMessage[];
  cards: ContentCard[];
  summaries: ThreadSummary[];
  dismissed: string[];
  edit: (draft: MemoryDraft) => void;
  refresh: () => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [error, setError] = useState("");
  const [importing, setImporting] = useState(false);
  const [scope, setScope] = useState("all");
  const [kind, setKind] = useState("all");
  const suggestions = memorySuggestions(messages, notes, dismissed);
  const run = async (work: () => Promise<unknown>, fallback: string) => {
    setError("");
    try {
      await work();
      await refresh();
    } catch (e) {
      setError(messageOf(e, fallback));
    }
  };

  // "all", "global", "agent" or a project id. Notes from deleted projects stay reachable.
  const projectIds = [...new Set(notes.flatMap((n) => (n.scope === "project" && n.cardId ? [n.cardId] : [])))];
  const inScope = notes.filter((n) =>
    scope === "all" || (scope === "global" || scope === "agent" ? (n.scope ?? "global") === scope : n.scope === "project" && n.cardId === scope))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const shown = inScope.filter((n) => kind === "all" || (n.kind ?? guessKind(n.text)) === kind);
  const current = shown.filter((n) => !n.replacedBy);
  const replaced = shown.filter((n) => n.replacedBy);
  const scopeLabel = scope === "all" ? "all saved notes and conversation summaries" : scope === "global" ? "notes used everywhere"
    : scope === "agent" ? "notes for single agents" : `notes for ${projectName(cards, scope)}`;
  const reset = () => {
    if (!window.confirm(`Forget ${inScope.length} note${inScope.length === 1 ? "" : "s"} (${scopeLabel})? This can't be undone. Export first if you want a copy. Chats and Brand Brain files stay.`)) return;
    void run(async () => {
      const isProject = !["all", "global", "agent"].includes(scope);
      const count = await changeMemory({ action: "reset", scope: isProject ? "project" : scope, ...(isProject ? { cardId: scope } : {}), expected: inScope.length });
      onToast(`Forgot ${count} note${count === 1 ? "" : "s"}`);
      setScope("all");
    }, "Could not reset memory.");
  };

  const row = (n: CreatorMemory) => (
    <li key={n.id} className="flex items-start gap-3 border-t border-[var(--color-border)] pt-2">
      <div className="min-w-0 flex-1">
        <p className="whitespace-pre-wrap break-words text-primary">{n.text}</p>
        <p className="mt-0.5 text-[11px]">
          {MEMORY_KINDS[n.kind ?? guessKind(n.text)]} · {whoUses(n, cards)} · {whereFrom(n, messages, cards)} · Updated {n.updatedAt.slice(0, 10)}
        </p>
        {!n.replacedBy && (n.scope ?? "global") !== "project" && looksPrivate(n.text) && (
          <p className="text-[11px] text-[var(--color-text-warning)]">Looks private to one client. Edit it to limit it to that project.</p>
        )}
      </div>
      <button className={secondary} onClick={() => edit(n)}>{n.replacedBy ? "Use again" : "Edit"}</button>
      <button className={secondary} onClick={() => {
        if (window.confirm("Forget this note? No agent will see it again.")) {
          void run(() => changeMemory({ action: "forget", id: n.id, updatedAt: n.updatedAt }), "Could not forget this note.");
        }
      }}>Forget</button>
    </li>
  );

  return (
    <section className="hud-panel mx-auto mb-5 max-w-5xl space-y-3 rounded-2xl p-4 text-xs text-secondary">
      {importing && <ImportDialog cards={cards} close={() => setImporting(false)} refresh={refresh} onToast={onToast} />}
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto flex items-center gap-2 text-sm font-semibold text-primary">
          <Brain size={16} /> Memory
        </h2>
        <button className={`${secondary} inline-flex items-center gap-1`} onClick={() => setImporting(true)}><Upload size={13} /> Import</button>
        <a className={`${secondary} inline-flex items-center gap-1`} href="/api/brain/memories" download><Download size={13} /> Export JSON</a>
        <a className={secondary} href="/api/brain/memories?format=md" download>Markdown</a>
        <button className={cta} onClick={() => edit({ text: "", scope: "global" })}>
          <Plus size={14} /> Add memory
        </button>
      </div>
      <p>
        Your agents use these notes in later chats. A note limited to one project is never sent from another. Suggestions stay on this
        computer until you save them.
      </p>
      {suggestions.length > 0 && (
        <div className="rounded-xl bg-[var(--color-background-muted)] p-3">
          <strong className="text-primary">Suggested from your chats</strong>
          {suggestions.map((s) => (
            <div key={s.sourceId} className="mt-2 flex flex-wrap items-center gap-1">
              <p className="min-w-48 flex-1 break-words">{s.text}</p>
              <button className={secondary} onClick={() => edit(memoryDraft(s.text, messages.find((m) => m.id === s.sourceId)))}>
                Review
              </button>
              <button className={secondary} onClick={() => run(() => changeMemory({ action: "dismiss", sourceId: s.sourceId }), "Could not dismiss this suggestion.")}>
                Dismiss
              </button>
            </div>
          ))}
        </div>
      )}
      {error && <p role="alert" className="text-[var(--color-text-error)]">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Filter by who uses it" className={field} value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="all">All notes</option>
          <option value="global">Used everywhere</option>
          <option value="agent">Single agents</option>
          {projectIds.map((id) => <option key={id} value={id}>{projectName(cards, id)}</option>)}
        </select>
        <select aria-label="Filter by type" className={field} value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="all">All types</option>
          {Object.entries(MEMORY_KINDS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <span>{current.length} in use{notes.length > NOTE_COUNT_LIMIT * 0.8 && `. ${notes.length} of ${NOTE_COUNT_LIMIT} saved`}</span>
        {inScope.length > 0 && kind === "all" && (
          <button className={`${secondary} ml-auto`} onClick={reset}>Forget {scope === "all" ? "everything" : "these"}…</button>
        )}
      </div>
      <ul className="max-h-96 space-y-2 overflow-y-auto">
        {current.map(row)}
        {!current.length && (
          <li>{notes.length ? "No notes match." : "Nothing saved yet. Use Remember under a chat message, or import a summary from another AI."}</li>
        )}
      </ul>
      {replaced.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium text-primary">{replaced.length} replaced. Kept here, never sent</summary>
          <ul className="mt-2 space-y-2">{replaced.map(row)}</ul>
        </details>
      )}
      {summaries.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium text-primary">Conversation summaries ({summaries.length})</summary>
          <p className="mt-1">Written when a chat gets too long to send whole. Used only in that chat.</p>
          {summaries.map((s) => (
            <div key={s.threadId} className="mt-2 border-t border-[var(--color-border)] pt-2">
              <div className="flex items-center justify-between">
                <strong className="text-primary">{s.threadId === STRATEGY_THREAD ? "Director chat" : projectName(cards, s.threadId)}</strong>
                <button className={secondary} onClick={() => run(() => changeMemory({ action: "forget-summary", threadId: s.threadId }), "Could not remove this summary.")}>Forget</button>
              </div>
              <ul className="list-disc space-y-1 pl-4">{s.points.map((p, i) => <li key={i}>{p.text}</li>)}</ul>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
