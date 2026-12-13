"use client";

import { useEffect, useRef, useState } from "react";
import { Brain, Plus } from "lucide-react";
import type { ChatMessage, CreatorMemory } from "@/lib/types";
import { MEMORY_LIMIT, memorySuggestions, NOTE_LIMIT } from "@/lib/creator-memory";

export type MemoryDraft = Partial<CreatorMemory> & { text: string };
const cta =
  "hud-cta inline-flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-40";
const secondary = "px-2 py-1 text-xs font-medium text-secondary hover:text-primary";

async function changeMemory(action: "save" | "dismiss" | "forget", draft: MemoryDraft) {
  const res = await fetch("/api/brain/memories", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...draft, action }),
  });
  if (!res.ok) throw new Error((await res.json()).error || "Could not update memory.");
}

export function MemoryDialog({
  draft,
  close,
  refresh,
}: {
  draft: MemoryDraft;
  close: () => void;
  refresh: () => Promise<void>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(draft.text);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  async function submit(forget = false) {
    if (
      forget &&
      !window.confirm(
        "Remove this shared memory from future prompts? Existing conversations will stay unchanged.",
      )
    )
      return;
    setBusy(true);
    try {
      await changeMemory(forget ? "forget" : "save", { ...draft, text });
      await refresh();
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save changes.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      aria-labelledby="memory-heading"
      ref={ref}
      onCancel={close}
      className="m-auto w-[min(92vw,32rem)] rounded-2xl border border-[var(--color-border)] bg-[var(--color-background-surface)] p-5 text-primary shadow-xl backdrop:bg-black/40"
    >
      <h2 id="memory-heading" className="flex items-center gap-2 text-sm font-semibold">
        <Brain size={16} /> {draft.id ? "Edit shared memory" : "Remember across projects"}
      </h2>
      <p className="my-3 text-xs leading-relaxed text-secondary">
        Keep a decision, audience insight or writing preference. Future project chats will share it with
        your chosen AI provider. Leave out secrets and private client details.
      </p>
      <textarea
        aria-label="Memory"
        rows={7}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Paste a short summary from another chat or write a preference…"
        className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3 text-sm"
      />
      <p className="mt-1 text-right text-xs text-secondary">
        {text.length} / {NOTE_LIMIT}
      </p>
      {error && (
        <p role="alert" className="text-xs text-[var(--color-text-error)]">
          {error}
        </p>
      )}
      <div className="mt-4 flex items-center justify-end gap-2">
        {draft.id && (
          <button disabled={busy} onClick={() => submit(true)} className={secondary + " mr-auto"}>
            Forget
          </button>
        )}
        <button disabled={busy} onClick={close} className={secondary}>
          Cancel
        </button>
        <button
          disabled={busy || !text.trim() || text.length > NOTE_LIMIT}
          onClick={() => submit()}
          className={cta}
        >
          Save memory
        </button>
      </div>
    </dialog>
  );
}

export function MemoryPanel({
  notes,
  messages,
  dismissed,
  edit,
  refresh,
}: {
  notes: CreatorMemory[];
  messages: ChatMessage[];
  dismissed: string[];
  edit: (draft: MemoryDraft) => void;
  refresh: () => Promise<void>;
}) {
  const [error, setError] = useState("");
  const suggestions = memorySuggestions(messages, notes, dismissed);
  const used = notes.reduce((sum, n) => sum + n.text.length, 0);
  return (
    <section className="hud-panel mx-auto mb-5 max-w-5xl space-y-3 rounded-2xl p-4 text-xs text-secondary">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-primary">
          <Brain size={16} /> Shared memory
        </h2>
        <button className={cta} onClick={() => edit({ text: "" })}>
          <Plus size={14} /> Add memory
        </button>
      </div>
      <p>
        Saved notes guide future chats in every project. Suggestions come from your recent messages and
        stay local until you save them.
      </p>
      {suggestions.length > 0 && (
        <div className="rounded-xl bg-[var(--color-background-muted)] p-3">
          <strong className="text-primary">Suggested from your chats</strong>
          {suggestions.map((s) => (
            <div key={s.sourceId} className="mt-2 flex flex-wrap items-center gap-1">
              <p className="min-w-48 flex-1 break-words">{s.text}</p>
              <button className={secondary} onClick={() => edit(s)}>
                Review
              </button>
              <button
                className={secondary}
                onClick={async () => {
                  try {
                    await changeMemory("dismiss", s);
                    await refresh();
                  } catch {
                    setError("Could not dismiss this suggestion.");
                  }
                }}
              >
                Dismiss
              </button>
            </div>
          ))}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <details>
        <summary className="cursor-pointer font-medium text-primary">
          {notes.length} saved · {used.toLocaleString()} / {MEMORY_LIMIT.toLocaleString()} characters
        </summary>
        {notes.map((n) => (
          <div
            key={n.id}
            className="mt-2 flex items-start gap-3 border-t border-[var(--color-border)] pt-2"
          >
            <p className="min-w-0 flex-1 whitespace-pre-wrap break-words">{n.text}</p>
            <button className={secondary} onClick={() => edit(n)}>
              Edit
            </button>
          </div>
        ))}
        {!notes.length && (
          <p className="mt-2">
            Use Remember beside a chat message, or add a summary from another conversation.
          </p>
        )}
      </details>
    </section>
  );
}
