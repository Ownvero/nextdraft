"use client";

import { useEffect, useRef, useState } from "react";
import type { BriefContent, BriefItem } from "@/lib/editing-brief";

interface Draft { content: BriefContent; untick: string[]; draftHash: string }
const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
const heading = "mt-4 mb-1 text-xs font-semibold text-primary";

/** The creator checks exactly what another editor will receive, then approves it. */
export default function BriefDialog({ jobId, cardId, close, onApproved }: {
  jobId: string;
  cardId?: string;
  close: () => void;
  onApproved: (briefId: string) => Promise<void>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const post = async (body: object) => {
    const res = await fetch("/api/video/editing-brief", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId, cardId, ...body }),
    });
    const json = await res.json();
    if (!res.ok) throw Object.assign(new Error(json.error || "Could not prepare the brief."), { status: res.status });
    return json;
  };
  const load = async () => {
    const next = (await post({ action: "draft" })) as Draft;
    setDraft(next);
    const skip = new Set(next.untick);
    setChosen(new Set([...next.content.preferences, ...next.content.decisions].filter((i) => !skip.has(i.id)).map((i) => i.id)));
  };
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    load().catch((e) => setError(e.message));
    return () => dialog.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const approve = async () => {
    setBusy(true);
    setError("");
    try {
      const { brief } = await post({ action: "approve", draftHash: draft!.draftHash, include: [...chosen], note });
      await onApproved(brief.id);
      close();
    } catch (e) {
      if ((e as { status?: number }).status === 409) await load().catch(() => {});
      setError(e instanceof Error ? e.message : "Could not approve the brief.");
    } finally {
      setBusy(false);
    }
  };

  const c = draft?.content;
  const items = (title: string, list: BriefItem[]) => list.length > 0 && (
    <>
      <h3 className={heading}>{title}</h3>
      {list.map((item) => (
        <label key={item.id} className="flex items-start gap-2 py-1">
          <input type="checkbox" className="mt-0.5" checked={chosen.has(item.id)} onChange={(e) => {
            const next = new Set(chosen);
            if (e.target.checked) next.add(item.id); else next.delete(item.id);
            setChosen(next);
          }} />
          <span className="min-w-0">{item.text} <span className="text-secondary">({item.source.date.slice(0, 10)})</span></span>
        </label>
      ))}
    </>
  );
  return (
    <dialog ref={ref} aria-labelledby="brief-heading" onCancel={close}
      className="m-auto max-h-[88vh] w-[min(94vw,42rem)] overflow-y-auto rounded-2xl border border-[var(--color-border)] bg-[var(--color-background-surface)] p-5 text-xs leading-relaxed text-primary shadow-xl backdrop:bg-black/40">
      <h2 id="brief-heading" className="text-sm font-semibold">Review the editing brief</h2>
      <p className="mt-1 text-secondary">This is everything the other editor receives. Untick what it shouldn’t have. Notes that look private or out of date start unticked.</p>
      {!c && !error && <p className="mt-4 text-secondary">Reading the timeline…</p>}
      {c && (
        <>
          <h3 className={heading}>{c.project.title}, cut v{c.cut.version}</h3>
          {c.project.objective && <p>{c.project.objective}</p>}
          {items("Editing preferences", c.preferences)}
          {items("Decisions in this project", c.decisions)}
          <h3 className={heading}>Requests, in order</h3>
          <ol className="list-decimal space-y-1 pl-4">{c.revisions.map((r) => <li key={r.version} className="whitespace-pre-wrap">{r.request}</li>)}</ol>
          <h3 className={heading}>Timeline</h3>
          <p>
            {clock(c.timeline.durationSec)}, {c.timeline.clips.length} clip{c.timeline.clips.length === 1 ? "" : "s"}, {c.timeline.removed.length} removed,{" "}
            {c.timeline.graphics.length} graphic{c.timeline.graphics.length === 1 ? "" : "s"}, {c.timeline.music.length} music track{c.timeline.music.length === 1 ? "" : "s"}.
          </p>
          <h3 className={heading}>Files it points to</h3>
          <ul>{c.media.map((m) => <li key={m.id} className="break-all">{m.name} <span className="text-secondary">{m.path}</span></li>)}</ul>
          <h3 className={heading}>What won’t carry over</h3>
          <ul className="list-disc pl-4">{c.limits.map((l) => <li key={l}>{l}</li>)}</ul>
          <textarea aria-label="Note for the editor" rows={2} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="Add a note (optional)"
            className="mt-4 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] p-2" />
        </>
      )}
      {error && <p role="alert" className="mt-3 text-[var(--color-text-error)]">{error}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" disabled={busy} onClick={close} className="px-2 py-1 font-medium text-secondary hover:text-primary">Cancel</button>
        <button type="button" disabled={busy || !draft} onClick={approve} className="hud-cta rounded-lg px-3 py-2 font-semibold disabled:opacity-40">{busy ? "Preparing…" : "Approve and export"}</button>
      </div>
    </dialog>
  );
}
