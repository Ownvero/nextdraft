"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  Copy,
  Film,
  Flame,
  Link2,
  MessageSquareText,
  RefreshCw,
  Send,
  Sparkles,
  Trophy,
  Wand2,
} from "lucide-react";
import type { ContentCard } from "@/lib/types";

interface ViralLabTabProps {
  cards: ContentCard[];
  initialCardId?: string | null;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
  onOpenStudio: (cardId: string) => void;
  onOpenPublish: (cardId: string) => void;
}

export default function ViralLabTab({
  cards,
  initialCardId,
  onRefresh,
  onToast,
  onOpenStudio,
  onOpenPublish,
}: ViralLabTabProps) {
  const [selectedId, setSelectedId] = useState<string>(
    initialCardId || cards[0]?.id || ""
  );
  const [referenceUrl, setReferenceUrl] = useState("");
  const [yourTopic, setYourTopic] = useState("");
  const [durationSec, setDurationSec] = useState(45);
  const [ctaKeyword, setCtaKeyword] = useState("SYSTEM");
  const [loadingStep, setLoadingStep] = useState<
    null | "teardown" | "hooks" | "script" | "engagement"
  >(null);
  const [activeHook, setActiveHook] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (initialCardId) setSelectedId(initialCardId);
  }, [initialCardId]);

  const card = cards.find((c) => c.id === selectedId) || cards[0] || null;

  useEffect(() => {
    if (card) {
      setReferenceUrl(card.referenceUrl || "");
      setYourTopic(card.title || "");
      setActiveHook(card.hook || card.rankedHooks?.[0]?.hook || "");
      setError(null);
    }
  }, [card?.id]);

  const copyText = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    onToast("Copied to clipboard");
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const runStep = async (
    action: "teardown" | "hooks" | "script" | "engagement",
    extra?: Record<string, unknown>
  ) => {
    if (!card && action !== "teardown") return;
    setLoadingStep(action);
    setError(null);
    try {
      const res = await fetch("/api/viral-lab", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          cardId: card?.id,
          referenceUrl,
          yourTopic,
          durationSec,
          ctaKeyword,
          ...extra,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Step failed");
      if (json.card?.id) setSelectedId(json.card.id);
      if (action === "hooks" && json.hooks?.[0]?.hook) {
        setActiveHook(json.hooks[0].hook);
      }
      await onRefresh();
      const labels = {
        teardown: "Viral format deconstructed & saved to card",
        hooks: `Generated ${json.hooks?.length || 10} ranked hooks`,
        script: "Film-ready script written in your voice",
        engagement: "Caption, first comment & DM pack ready (synced to Publish)",
      };
      onToast(labels[action]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally {
      setLoadingStep(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Header Controls */}
      <div className="hud-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
            <Flame className="h-4 w-4" /> Viral Content Chain:
          </div>
          <select
            value={card?.id || ""}
            onChange={(e) => setSelectedId(e.target.value)}
            className="min-w-[260px] rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-1.5 text-xs font-medium text-primary"
          >
            {cards.map((c) => (
              <option key={c.id} value={c.id}>
                [{c.stage.toUpperCase()}] {c.title}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] text-secondary">
          <span className="rounded-full bg-[var(--color-background-muted)] px-2.5 py-1">
            1. Format Teardown
          </span>
          <ArrowRight className="h-3 w-3 text-zinc-600" />
          <span className="rounded-full bg-[var(--color-background-muted)] px-2.5 py-1">
            2. 10 Ranked Hooks
          </span>
          <ArrowRight className="h-3 w-3 text-zinc-600" />
          <span className="rounded-full bg-[var(--color-background-muted)] px-2.5 py-1">
            3. Script
          </span>
          <ArrowRight className="h-3 w-3 text-zinc-600" />
          <span className="rounded-full bg-[var(--color-background-muted)] px-2.5 py-1">
            4. Caption &amp; DM Pack
          </span>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-[var(--color-text-error)]">
          {error}
        </div>
      )}

      {/* STEP 1: PASTE VIRAL URL -> FORMAT TEARDOWN */}
      <div className="hud-panel rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-primary">
            <Link2 className="h-4 w-4 text-orange-400" /> Step 1. Format Teardown
          </h2>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs text-secondary">
              Reference Video URL (optional)
            </label>
            <input
              value={referenceUrl}
              onChange={(e) => setReferenceUrl(e.target.value)}
              placeholder="https://youtube.com/shorts/... or https://instagram.com/reel/..."
              className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-orange-500/60"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-secondary">
              Your Video Topic / Angle
            </label>
            <input
              value={yourTopic}
              onChange={(e) => setYourTopic(e.target.value)}
              placeholder="e.g., How I built a local AI content team on my Mac"
              className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-orange-500/60"
            />
          </div>
        </div>

        <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
          <button
            onClick={() => runStep("teardown")}
            disabled={loadingStep !== null}
            className="inline-flex items-center gap-2 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-orange-500 disabled:opacity-40"
          >
            {loadingStep === "teardown" ? (
              <>
                <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Deconstructing...
              </>
            ) : (
              <>
                <Flame className="h-3.5 w-3.5" /> Deconstruct Format
              </>
            )}
          </button>

          <button
            onClick={() => runStep("hooks")}
            disabled={loadingStep !== null || !card}
            className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border-emphasized)] bg-[var(--color-background-muted)] px-4 py-2 text-xs font-semibold text-primary transition hover:bg-[var(--color-overlay-hover)] disabled:opacity-40"
          >
            {loadingStep === "hooks" ? (
              <>
                <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Ranking 10
                Hooks (Claude)...
              </>
            ) : (
              <>
                <Trophy className="h-3.5 w-3.5" /> Step 2. Generate 10 Ranked
                Hooks
              </>
            )}
          </button>
        </div>

        {card?.formatBreakdown && (
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-4 lg:col-span-2">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-orange-400">
                Format Blueprint
              </div>
              <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap font-sans text-xs leading-relaxed text-primary">
                {card.formatBreakdown}
              </pre>
            </div>
            {card.referenceTranscript && (
              <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-4">
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-secondary">
                  Reference Transcript
                </div>
                <p className="max-h-72 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-secondary">
                  {card.referenceTranscript}
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* STEP 2: 10 RANKED HOOKS PICKER */}
      {card && (card.rankedHooks?.length ?? 0) > 0 && (
        <div className="hud-panel rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-primary">
              <Trophy className="h-4 w-4 text-amber-400" /> Step 2. Ranked Hooks
            </h2>

            <div className="flex items-center gap-2">
              <select
                value={durationSec}
                onChange={(e) => setDurationSec(Number(e.target.value))}
                className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2.5 py-1.5 text-xs text-primary"
              >
                <option value={30}>30s Punchy Short</option>
                <option value={45}>45s Reel / Short</option>
                <option value={60}>60s Deep Short</option>
              </select>
              <button
                onClick={() =>
                  runStep("script", { selectedHook: activeHook, durationSec })
                }
                disabled={loadingStep !== null || !activeHook.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-primary hover:bg-indigo-500 disabled:opacity-40"
              >
                {loadingStep === "script" ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Writing
                    Script...
                  </>
                ) : (
                  <>
                    <Wand2 className="h-3.5 w-3.5" /> Step 3. Write Script From
                    Selected Hook
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {card.rankedHooks?.map((h) => {
              const selected = activeHook === h.hook;
              return (
                <button
                  key={h.rank}
                  type="button"
                  onClick={() => setActiveHook(h.hook)}
                  className={`rounded-xl border p-3.5 text-left transition ${
                    selected
                      ? "border-[var(--color-border-emphasized)] bg-[var(--color-overlay-hover)]"
                      : "border-[var(--color-border)] bg-[var(--color-background-muted)] hover:border-[var(--color-border-emphasized)]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold">
                      <span
                        className={`rounded px-1.5 py-0.5 ${
                          h.rank <= 3
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-[var(--color-background-muted)] text-secondary"
                        }`}
                      >
                        #{h.rank}
                      </span>
                      <span className="text-indigo-300">{h.archetype}</span>
                    </span>
                    {selected && (
                      <span className="text-[10px] font-semibold uppercase text-indigo-300">
                        Selected
                      </span>
                    )}
                  </div>
                  <div className="mt-2 text-xs font-medium text-primary">
                    &ldquo;{h.hook}&rdquo;
                  </div>
                  {h.why && (
                    <div className="mt-1 text-[11px] text-secondary">{h.why}</div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* STEP 3 & 4: SCRIPT + CAPTION/FIRST COMMENT/DM PACK */}
      {card && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Step 3: Film-Ready Script */}
          <div className="hud-panel flex flex-col rounded-2xl p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-primary">
                <Sparkles className="h-4 w-4 text-violet-400" /> Step 3.
                Film-Ready Script
              </h2>
              <div className="flex items-center gap-1.5">
                {card.script && (
                  <button
                    onClick={() => copyText("script", card.script)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--color-border)] px-2.5 py-1 text-[11px] text-primary hover:bg-[var(--color-background-muted)]"
                  >
                    {copiedKey === "script" ? (
                      <Check className="h-3 w-3 text-[var(--color-text-success)]" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    Copy
                  </button>
                )}
                <button
                  onClick={() => onOpenStudio(card.id)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[var(--color-background-muted)] px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-zinc-700"
                >
                  <Film className="h-3 w-3" /> Video Studio →
                </button>
              </div>
            </div>
            <pre className="mt-3 max-h-[380px] flex-1 overflow-y-auto whitespace-pre-wrap rounded-lg border border-[var(--color-border)]/80 bg-[var(--color-background-muted)] p-3.5 font-mono text-xs leading-relaxed text-primary">
              {card.script ||
                "Pick a hook above and click 'Write Script' to generate a film-ready script in your voice."}
            </pre>
          </div>

          {/* Step 4: Caption, First Comment & Comment/DM Pack */}
          <div className="hud-panel flex flex-col rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-primary">
                <MessageSquareText className="h-4 w-4 text-[var(--color-text-success)]" /> Step
                4. Caption, First Comment &amp; DM Pack
              </h2>
              <div className="flex items-center gap-1.5">
                <input
                  value={ctaKeyword}
                  onChange={(e) => setCtaKeyword(e.target.value)}
                  placeholder="DM Keyword"
                  className="w-24 rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2 py-1 text-[11px] text-primary"
                />
                <button
                  onClick={() => runStep("engagement", { ctaKeyword })}
                  disabled={loadingStep !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-primary hover:bg-emerald-500 disabled:opacity-40"
                >
                  {loadingStep === "engagement" ? (
                    <RefreshCw className="h-3 w-3 animate-spin" />
                  ) : (
                    <Send className="h-3 w-3" />
                  )}
                  Generate Pack
                </button>
              </div>
            </div>

            <div className="mt-3 space-y-3 text-xs">
              <div className="rounded-lg border border-[var(--color-border)]/80 bg-[var(--color-background-muted)] p-3">
                <div className="flex items-center justify-between text-[11px] font-semibold text-secondary">
                  <span>CAPTION &amp; HASHTAGS (SYNCED TO PUBLISH)</span>
                  {card.publishCaption && (
                    <button
                      onClick={() =>
                        copyText("caption", card.publishCaption || "")
                      }
                      className="text-indigo-400 hover:text-indigo-300"
                    >
                      {copiedKey === "caption" ? "Copied" : "Copy"}
                    </button>
                  )}
                </div>
                <p className="mt-1.5 whitespace-pre-wrap text-primary">
                  {card.publishCaption || "Not generated yet."}
                </p>
              </div>

              <div className="rounded-lg border border-[var(--color-border)]/80 bg-[var(--color-background-muted)] p-3">
                <div className="flex items-center justify-between text-[11px] font-semibold text-secondary">
                  <span>PINNED FIRST COMMENT</span>
                  {card.firstComment && (
                    <button
                      onClick={() => copyText("first", card.firstComment || "")}
                      className="text-indigo-400 hover:text-indigo-300"
                    >
                      {copiedKey === "first" ? "Copied" : "Copy"}
                    </button>
                  )}
                </div>
                <p className="mt-1.5 whitespace-pre-wrap text-primary">
                  {card.firstComment || "Not generated yet."}
                </p>
              </div>

              <div className="rounded-lg border border-[var(--color-border)]/80 bg-[var(--color-background-muted)] p-3">
                <div className="flex items-center justify-between text-[11px] font-semibold text-secondary">
                  <span>PUBLIC COMMENT REPLIES</span>
                  {card.commentReplies && (
                    <button
                      onClick={() =>
                        copyText("replies", card.commentReplies || "")
                      }
                      className="text-indigo-400 hover:text-indigo-300"
                    >
                      {copiedKey === "replies" ? "Copied" : "Copy"}
                    </button>
                  )}
                </div>
                <p className="mt-1.5 whitespace-pre-wrap text-primary">
                  {card.commentReplies || "Not generated yet."}
                </p>
              </div>

              <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--color-text-success)]">
                  <span>KEYWORD DM DELIVERY TEMPLATE (MANYCHAT / MANUAL)</span>
                  {card.dmTemplate && (
                    <button
                      onClick={() => copyText("dm", card.dmTemplate || "")}
                      className="text-[var(--color-text-success)] hover:text-emerald-200"
                    >
                      {copiedKey === "dm" ? "Copied" : "Copy"}
                    </button>
                  )}
                </div>
                <p className="mt-1.5 whitespace-pre-wrap text-primary">
                  {card.dmTemplate || "Not generated yet."}
                </p>
              </div>

              {card.publishCaption && (
                <button
                  onClick={() => onOpenPublish(card.id)}
                  className="w-full rounded-lg border border-indigo-500/40 bg-indigo-500/15 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/25"
                >
                  Open in Publish &amp; Schedule →
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
