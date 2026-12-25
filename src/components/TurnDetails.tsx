"use client";

import type { ChatMessage } from "@/lib/types";

const SECTIONS: Record<string, string> = {
  instructions: "Instructions and Brand Brain",
  memory: "Saved notes",
  project: "Project",
  conversation: "Recent messages",
  earlier: "Older messages",
  live: "Live research",
  files: "Files",
  message: "Your message",
};
const n = (value: number) => value.toLocaleString();
const plural = (count: number, word: string) => `${n(count)} ${word}${count === 1 ? "" : "s"}`;

/** What a reply was based on. Counts and settings only, so it is safe to share in a bug report. */
export default function TurnDetails({ message }: { message: ChatMessage }) {
  const c = message.context;
  if (!c) return null;
  const total = Object.values(c.sections).reduce((a, b) => a + b, 0);
  const model = c.answeredBy ?? c.model;
  return (
    <>
      {c.stoppedEarly && (
        <p className="mt-1 text-[11px] text-[var(--color-text-warning)]">
          This reply hit the length limit and may be cut off. Ask it to continue.
        </p>
      )}
      <details className="text-[10px] text-secondary">
        <summary className="cursor-pointer hover:text-primary">What this reply used</summary>
        <div className="mt-1 max-w-md space-y-1 rounded-lg border border-[var(--color-border)] p-2 text-[11px]">
          <p>
            {model} through {c.provider}
            {c.effort ? `, ${c.effort} effort` : ""}, {(c.ms / 1000).toFixed(1)}s
          </p>
          <p>
            About {n(total)} tokens sent. Limit {n(c.budget)}; the model can hold {n(c.window)}.
          </p>
          <ul>
            {Object.entries(c.sections).filter(([, size]) => size > 0).map(([key, size]) => (
              <li key={key} className="flex justify-between gap-4">
                <span>{SECTIONS[key] ?? key}</span>
                <span className="font-mono">{n(size)}</span>
              </li>
            ))}
          </ul>
          <p>
            {plural(c.history.total, "earlier message")}: {n(c.history.verbatim)} in full, {n(c.history.recalled)} quoted,{" "}
            {n(c.history.omitted)} left out.
            {c.summaryPoints > 0 && ` ${plural(c.summaryPoints, "point")} from the summary.`}
          </p>
          <p>
            {plural(c.memories.used.length, "saved note")} used.
            {c.memories.otherScopes > 0 && ` ${n(c.memories.otherScopes)} kept out because they belong to another project or agent.`}
            {c.memories.noRoom > 0 && ` ${n(c.memories.noRoom)} didn't fit.`}
          </p>
          {c.excerpted.length > 0 && <p>Shown in part: {c.excerpted.join(", ")}.</p>}
        </div>
      </details>
    </>
  );
}
