"use client";

import { useEffect, useRef, useState } from "react";
import { Brain, FileText, FolderPlus, RefreshCw, Send, X } from "lucide-react";
import { AgentAvatar, type StudioPersona } from "./AgentAvatar";
import { MemorySuggestion, type MemoryDraft } from "./CreatorMemories";
import TurnDetails from "./TurnDetails";
import { renderFormattedText } from "./markdown";
import {
  ATTACHMENT_EXTS,
  FILES_ONLY_PROMPT,
  MAX_ATTACHMENT_BYTES,
  MAX_FILES_PER_MESSAGE,
  attachmentTypeError,
  type ChatFile,
} from "@/lib/attachment-types";
import { memoryDraft } from "@/lib/creator-memory";
import { STRATEGY_THREAD } from "@/lib/threads";
import type { AgentRole, ChatMessage, ContentCard, CreatorMemory } from "@/lib/types";

const DRAFT_KEY = "nextdraft-director-draft";
const STARTERS = [
  "What should I be focusing on right now, and why?",
  "Challenge my positioning. Where is it weak?",
  "I have a half-formed idea. Help me find out if it's any good.",
];
const quiet = "inline-flex items-center gap-1 text-[11px] text-secondary hover:text-primary";

/** The ongoing conversation that belongs to no project. Nothing is produced from here. */
export default function DirectorChat({
  messages,
  notes,
  dismissed,
  working,
  describeAgent,
  editMemory,
  openMemory,
  refresh,
  onProject,
}: {
  messages: ChatMessage[];
  notes: CreatorMemory[];
  dismissed: string[];
  /** The server is still answering, for example after a reload. */
  working: boolean;
  describeAgent: (role: AgentRole) => { name: string; persona: StudioPersona };
  editMemory: (draft: MemoryDraft) => void;
  openMemory: () => void;
  refresh: () => Promise<void>;
  onProject: (card: ContentCard) => void;
}) {
  const [prompt, setPrompt] = useState("");
  const [files, setFiles] = useState<ChatFile[]>([]);
  const [uploading, setUploading] = useState(0);
  const [pending, setPending] = useState<{ text: string; files: ChatFile[] } | null>(null);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState<{ title: string; text: string; sourceMessageId: string } | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const busy = pending !== null || working;

  useEffect(() => {
    try { setPrompt(window.localStorage.getItem(DRAFT_KEY) ?? ""); } catch {}
  }, []);
  const write = (text: string) => {
    setPrompt(text);
    try { window.localStorage.setItem(DRAFT_KEY, text); } catch {}
  };
  useEffect(() => { endRef.current?.scrollIntoView(); }, [messages.length, busy]);

  const attach = async (list: File[]) => {
    setError("");
    const room = MAX_FILES_PER_MESSAGE - files.length;
    if (list.length > room) setError(`Attach up to ${MAX_FILES_PER_MESSAGE} files per message.`);
    for (const file of list.slice(0, Math.max(0, room))) {
      const problem = attachmentTypeError(file.name) || (file.size > MAX_ATTACHMENT_BYTES ? `"${file.name}" is larger than 25 MB.` : null);
      if (problem) { setError(problem); continue; }
      setUploading((n) => n + 1);
      try {
        const res = await fetch(`/api/chat/attachments?cardId=${STRATEGY_THREAD}&filename=${encodeURIComponent(file.name)}`, {
          method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file,
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Could not attach that file.");
        setFiles((prev) => [...prev, json.file]);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not attach that file.");
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  const send = async (custom?: string) => {
    const sent = custom ? [] : files;
    const text = (custom ?? prompt).trim() || (sent.length ? FILES_ONLY_PROMPT : "");
    if (!text || busy || uploading) return;
    setPending({ text, files: sent });
    setError("");
    if (!custom) { write(""); setFiles([]); }
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: text, role: "chief", cardId: STRATEGY_THREAD,
          ...(sent.length ? { attachments: { files: sent.map(({ id, name, kind }) => ({ id, name, kind })) } } : {}),
        }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        // Refused before it was sent, so give the message back.
        if ([400, 404, 409].includes(res.status) && !custom) { write(text); setFiles(sent); }
        throw new Error(json.error || "Director couldn't answer.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Director couldn't answer.");
    } finally {
      await refresh().catch(() => {});
      setPending(null);
    }
  };

  const startProject = async () => {
    if (!starting) return;
    try {
      const res = await fetch("/api/cards", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: starting.title.trim() || "New project", stage: "idea",
          strategyBrief: { text: starting.text, sourceMessageId: starting.sourceMessageId },
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not start the project.");
      await refresh();
      setStarting(null);
      onProject(json.card);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start the project.");
    }
  };

  const clear = async () => {
    if (!window.confirm("Clear this whole conversation and its summary? Saved notes and projects stay.")) return;
    await fetch(`/api/chat?cardId=${STRATEGY_THREAD}`, { method: "DELETE" });
    await refresh();
  };

  // The server stores the message as soon as it starts, so don't show it twice.
  const lastUser = messages.findLast((m) => m.sender === "user");
  const showPending = pending && !(lastUser?.content === pending.text && messages.at(-1) === lastUser);

  return (
    <div className="mx-auto flex h-full w-full max-w-3xl flex-col"
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        void attach(Array.from(e.dataTransfer.files));
      }}>
      <div className="flex items-center gap-3 pb-2">
        <p className="mr-auto text-xs text-secondary">One ongoing conversation. Nothing gets made until you start a project.</p>
        {messages.length > 0 && <button type="button" className={quiet} onClick={clear}>Clear</button>}
        <button type="button" className={quiet} onClick={openMemory}><Brain size={13} /> Memory · {notes.filter((n) => !n.replacedBy).length}</button>
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto py-3 pr-1">
        {!messages.length && !pending && (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <AgentAvatar persona="director" size={48} />
            <h2 className="mt-3 text-base font-semibold text-primary">What’s on your mind?</h2>
            <p className="mt-1 max-w-md text-xs text-secondary">
              Your content, your business, an idea you’re unsure about. Director picks up here where you left off, whichever AI you choose.
            </p>
            <div className="mt-4 flex flex-col gap-2">
              {STARTERS.map((q) => (
                <button key={q} type="button" onClick={() => send(q)}
                  className="rounded-full border border-[var(--color-border)] bg-[var(--color-background-muted)] px-4 py-2 text-xs text-primary hover:border-[var(--color-border-emphasized)]">{q}</button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) => {
          const isUser = m.sender === "user";
          const agent = isUser ? null : describeAgent(m.sender as AgentRole);
          return (
            <div key={m.id} className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}>
              {agent && (
                <div className="mb-1 flex items-center gap-2 text-[11px] font-semibold text-primary">
                  <AgentAvatar persona={agent.persona} size={18} /> {agent.name}
                </div>
              )}
              <div className={isUser
                ? "max-w-[85%] whitespace-pre-wrap rounded-2xl bg-[var(--color-accent)] px-4 py-2.5 text-sm leading-relaxed text-[var(--color-on-accent)]"
                : "w-full space-y-1 text-sm leading-relaxed text-primary"}>
                {m.attachments?.files?.map((f) => (
                  <span key={f.id} className="mb-1 mr-1 inline-flex items-center gap-1 rounded bg-black/20 px-1.5 py-0.5 text-[11px]"><FileText className="h-3 w-3" /> {f.name}</span>
                ))}
                {isUser ? m.content : renderFormattedText(m.content)}
              </div>
              {isUser && <MemorySuggestion message={m} notes={notes} dismissed={dismissed} edit={editMemory} refresh={refresh} />}
              <div className="mt-1.5 flex flex-wrap items-start gap-3">
                <button type="button" className={quiet}
                  onClick={() => editMemory(notes.find((n) => n.sourceId === m.id) ?? memoryDraft(m.content, m))}>
                  <Brain size={11} /> {notes.some((n) => n.sourceId === m.id) ? "Edit memory" : "Remember"}
                </button>
                {!isUser && m.context && (
                  <button type="button" className={quiet} onClick={() => setStarting({ title: "", text: m.content, sourceMessageId: m.id })}>
                    <FolderPlus size={11} /> Start project
                  </button>
                )}
                <TurnDetails message={m} />
              </div>
              {starting?.sourceMessageId === m.id && (
                <form className="mt-2 w-full space-y-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-surface)] p-3 text-xs"
                  onSubmit={(e) => { e.preventDefault(); void startProject(); }}>
                  <input autoFocus aria-label="Project name" placeholder="Project name" value={starting.title}
                    onChange={(e) => setStarting({ ...starting, title: e.target.value })}
                    className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2.5 py-2 text-primary" />
                  <textarea aria-label="What this project is for" rows={6} value={starting.text}
                    onChange={(e) => setStarting({ ...starting, text: e.target.value })}
                    className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] p-2.5 text-primary" />
                  <div className="flex items-center justify-end gap-3">
                    <span className="mr-auto text-secondary">Every agent on the project sees this brief. Trim it to what matters.</span>
                    <button type="button" className={quiet} onClick={() => setStarting(null)}>Cancel</button>
                    <button type="submit" disabled={!starting.title.trim() || !starting.text.trim()} className="hud-cta rounded-lg px-3 py-1.5 font-semibold disabled:opacity-40">Start project</button>
                  </div>
                </form>
              )}
            </div>
          );
        })}
        {showPending && (
          <div className="flex justify-end">
            <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl bg-[var(--color-accent)] px-4 py-2.5 text-sm text-[var(--color-on-accent)]">{pending.text}</div>
          </div>
        )}
        {busy && (
          <div role="status" className="flex items-center gap-2 text-xs text-secondary"><AgentAvatar persona="director" size={20} working /> Thinking…</div>
        )}
        <div ref={endRef} />
      </div>

      {error && <div role="alert" className="mb-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-[var(--color-text-error)]">{error}</div>}
      <form className="hud-panel rounded-2xl p-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        {(files.length > 0 || uploading > 0) && (
          <div className="mb-2 flex flex-wrap gap-1.5 text-[11px]">
            {files.map((f) => (
              <span key={f.id} className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] px-2 py-0.5 text-primary">
                <FileText className="h-3 w-3" /> {f.name}
                <button type="button" aria-label={`Remove ${f.name}`} onClick={() => {
                  setFiles((prev) => prev.filter((x) => x.id !== f.id));
                  fetch(`/api/chat/attachments?cardId=${STRATEGY_THREAD}&id=${f.id}`, { method: "DELETE" }).catch(() => {});
                }}><X className="h-3 w-3" /></button>
              </span>
            ))}
            {uploading > 0 && <span className="inline-flex items-center gap-1 text-secondary"><RefreshCw className="h-3 w-3 animate-spin" /> Reading file...</span>}
          </div>
        )}
        <textarea
          rows={3}
          aria-label="Message Director"
          value={prompt}
          placeholder="Talk to Director…"
          onChange={(e) => write(e.target.value)}
          onPaste={(e) => {
            const pasted = Array.from(e.clipboardData.files);
            if (!pasted.length) return;
            e.preventDefault();
            void attach(pasted);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
          }}
          className="w-full resize-y bg-transparent px-1.5 py-1 text-sm text-primary outline-none placeholder:text-secondary"
        />
        <div className="flex items-center justify-between">
          <input ref={fileRef} type="file" multiple hidden accept={ATTACHMENT_EXTS.join(",")} onChange={(e) => {
            void attach(Array.from(e.target.files ?? []));
            e.target.value = "";
          }} />
          <button type="button" className={quiet} onClick={() => fileRef.current?.click()} title="Images, PDF, Word, TXT, MD or CSV. They are sent to your chosen AI.">
            <FileText size={12} /> Add file
          </button>
          <button type="submit" disabled={busy || uploading > 0 || (!prompt.trim() && !files.length)}
            className="hud-cta inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-40">
            <Send className="h-3.5 w-3.5" /> Send
          </button>
        </div>
      </form>
    </div>
  );
}
