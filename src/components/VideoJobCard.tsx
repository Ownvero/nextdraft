"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  Download,
  Film,
  FolderOpen,
  Link2,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Trash2,
  XCircle,
} from "lucide-react";
import type { VideoJob } from "@/lib/types";
import ProjectExportBar from "./ProjectExportBar";

interface VideoJobCardProps {
  job: VideoJob;
  compact?: boolean;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
  onOpenPublish?: (cardId: string) => void;
  onDelete?: (jobId: string) => void;
}

function baseName(p: string): string {
  const clean = p.replace(/\/+$/, "");
  return clean.split("/").pop() || p;
}

export default function VideoJobCard({
  job,
  compact = false,
  onRefresh,
  onToast,
  onOpenPublish,
  onDelete,
}: VideoJobCardProps) {
  const [revisionText, setRevisionText] = useState("");
  const [revising, setRevising] = useState(false);

  const handleRevealInFinder = async (targetPath: string) => {
    const res = await fetch("/api/video/pick-local", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reveal", path: targetPath }),
    });
    if (res.ok) {
      onToast("Opened in Mac Finder");
    } else {
      onToast("Could not open Finder for that path");
    }
  };

  const handleCancel = async () => {
    await fetch("/api/video-jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cancel", jobId: job.id }),
    });
    await onRefresh();
    onToast("Stopped video agent job");
  };

  const handleRevise = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revisionText.trim() || revising) return;
    setRevising(true);
    try {
      const res = await fetch("/api/video-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "revise",
          jobId: job.id,
          cardId: job.cardId,
          prompt: revisionText.trim(),
        }),
      });
      if (res.ok) {
        setRevisionText("");
        await onRefresh();
        onToast(`Started revision v${(job.version || 1) + 1}`);
      } else {
        const j = await res.json();
        onToast(j.error || "Could not start revision");
      }
    } finally {
      setRevising(false);
    }
  };

  const isRunning = job.status === "running";
  const videoUrl = job.outputVideoPath
    ? `/api/media/stream?path=${encodeURIComponent(job.outputVideoPath)}&v=${encodeURIComponent(
        job.updatedAt
      )}`
    : null;

  const visibleLogs = isRunning ? job.logs.slice(-6) : job.logs.slice(-4);

  return (
    <div
      className={`rounded-xl ${
        isRunning
          ? "hud-panel-active"
          : "hud-panel"
      } ${compact ? "mt-2.5 p-3.5" : "p-5"}`}
    >
      {/* Top Status Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {isRunning ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--color-border-emphasized)] bg-[var(--color-background-muted)] px-2.5 py-0.5 text-[11px] font-semibold text-primary">
              <RefreshCw className="h-3 w-3 animate-spin" />
              Editing autonomously (v{job.version})
            </span>
          ) : job.status === "completed" ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-text-success)]">
              <CheckCircle2 className="h-3 w-3" />
              Ready (v{job.version}
              {job.outputDurationSec ? ` · ${job.outputDurationSec.toFixed(1)}s` : ""})
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--color-text-error)]">
              <XCircle className="h-3 w-3" />
              {job.status === "canceled" ? "Canceled" : "Failed"}
            </span>
          )}
          {!compact && (
            <span className="text-xs font-semibold text-primary">
              {job.title}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {isRunning && (
            <button
              onClick={handleCancel}
              className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-[var(--color-text-error)] hover:bg-red-500/20"
            >
              <Square className="h-3 w-3" /> Stop
            </button>
          )}
          {!compact && onDelete && !isRunning && (
            <button
              onClick={() => onDelete(job.id)}
              className="rounded-lg p-1 text-secondary hover:bg-[var(--color-background-muted)] hover:text-red-400"
              title="Delete job"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Attached Inputs Summary */}
      {(job.footagePaths.length > 0 || job.referencePath || job.referenceUrl) && (
        <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px]">
          {job.footagePaths.map((p) => (
            <span
              key={p}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] bg-zinc-900 px-2 py-0.5 text-primary"
            >
              {p.endsWith("/") ? (
                <FolderOpen className="h-3 w-3 text-amber-400" />
              ) : (
                <Film className="h-3 w-3 text-indigo-400" />
              )}
              {baseName(p)}
            </span>
          ))}
          {job.referencePath && (
            <span className="inline-flex items-center gap-1 rounded-md border border-orange-500/30 bg-orange-500/10 px-2 py-0.5 text-orange-200">
              <Sparkles className="h-3 w-3" /> Ref: {baseName(job.referencePath)}
            </span>
          )}
          {job.referenceUrl && (
            <span className="inline-flex items-center gap-1 rounded-md border border-orange-500/30 bg-orange-500/10 px-2 py-0.5 text-orange-200">
              <Link2 className="h-3 w-3" /> Ref URL
            </span>
          )}
        </div>
      )}

      {/* Live Agent Activity Feed */}
      {visibleLogs.length > 0 && (
        <div className="mt-3 space-y-1 rounded-lg border border-[var(--color-border)]/80 bg-[var(--color-background-muted)] p-2.5 font-mono text-[11px] text-secondary">
          {visibleLogs.map((l, idx) => (
            <div key={`${l.time}-${idx}`} className="flex gap-2">
              <span className="shrink-0 text-zinc-600">
                {new Date(l.time).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                })}
              </span>
              <span
                className={
                  idx === visibleLogs.length - 1 && isRunning
                    ? "text-indigo-300"
                    : "text-secondary"
                }
              >
                {l.message}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Error */}
      {job.error && (
        <div className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-[var(--color-text-error)]">
          {job.error}
        </div>
      )}

      {/* Agent Summary */}
      {job.summary && !isRunning && (
        <p className="mt-3 whitespace-pre-wrap text-xs leading-relaxed text-primary">
          {job.summary}
        </p>
      )}

      {/* Finished Playable Video + Export Actions */}
      {videoUrl && !isRunning && (
        <div className="mt-3 space-y-3">
          {job.status !== "completed" && (
            <p className="text-xs text-secondary">
              Previous successful render{job.outputVersion ? ` (v${job.outputVersion})` : ""}
            </p>
          )}
          <video
            key={videoUrl}
            src={videoUrl}
            controls
            className="max-h-[420px] w-full rounded-lg bg-black object-contain"
          />

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/api/media/stream?path=${encodeURIComponent(
                job.outputVideoPath || ""
              )}&download=1`}
              className="hud-cta inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" /> Download MP4
            </a>
            <button
              onClick={() => handleRevealInFinder(job.outputVideoPath || job.workDir)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-1.5 text-xs font-medium text-primary hover:border-[var(--color-border-emphasized)]"
            >
              <FolderOpen className="h-3.5 w-3.5" /> Reveal in Finder
            </button>
            {job.cardId && onOpenPublish && (
              <button
                onClick={() => onOpenPublish(job.cardId!)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25"
              >
                <Send className="h-3.5 w-3.5" /> Schedule &amp; Publish →
              </button>
            )}
          </div>
          <ProjectExportBar
            cardId={job.cardId}
            jobId={job.id}
            videoPath={job.outputVideoPath}
            title={job.title}
            compact
            onToast={onToast}
          />
        </div>
      )}

      {/* One-line revision loop */}
      {!isRunning && job.status !== "canceled" && (
        <form
          onSubmit={handleRevise}
          className="mt-3 flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] p-1.5 focus-within:border-indigo-500/60"
        >
          <input
            value={revisionText}
            onChange={(e) => setRevisionText(e.target.value)}
            placeholder="Want tweaks? e.g. Make the intro faster, swap text to gold, add a swoosh SFX..."
            className="flex-1 bg-transparent px-2 py-1 text-xs text-primary outline-none placeholder:text-secondary"
          />
          <button
            type="submit"
            disabled={!revisionText.trim() || revising}
            className="inline-flex items-center gap-1 rounded-md bg-[var(--color-background-muted)] px-3 py-1 text-xs font-medium text-primary hover:bg-indigo-600 disabled:opacity-40"
          >
            <Sparkles className="h-3 w-3" /> Revise
          </button>
        </form>
      )}
    </div>
  );
}
