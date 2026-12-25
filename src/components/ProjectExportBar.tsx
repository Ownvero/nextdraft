"use client";

import React, { useEffect, useState } from "react";
import { ClipboardCheck, ExternalLink, FileCode2, RefreshCw } from "lucide-react";

import BriefDialog from "./BriefDialog";

type ExportFormat = "premiere" | "davinci" | "bangon";

interface ProjectExportBarProps {
  cardId?: string;
  jobId?: string;
  videoPath?: string;
  title?: string;
  compact?: boolean;
  onToast: (msg: string) => void;
}

const FORMATS: { id: ExportFormat; label: string; ext: string }[] = [
  { id: "premiere", label: "Premiere", ext: ".xml" },
  { id: "davinci", label: "DaVinci", ext: ".fcpxml" },
  { id: "bangon", label: "Bang On Pro", ext: ".json" },
];

export default function ProjectExportBar({
  cardId,
  jobId,
  videoPath,
  title,
  compact = false,
  onToast,
}: ProjectExportBarProps) {
  const [exporting, setExporting] = useState<string | null>(null);
  const [bangOnKind, setBangOnKind] = useState<"filmcraft" | "legacy" | null>(null);
  const [reviewing, setReviewing] = useState(false);
  // The first Bang On Pro opens project folders. The FilmCraft-based one imports the timeline instead.
  const bangOnInstalled = bangOnKind === "legacy";

  useEffect(() => {
    let active = true;
    fetch("/api/video/export-project")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active) setBangOnKind(data?.bangOnKind ?? null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const triggerDownload = (url: string, filename: string) => {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleExport = async (format: ExportFormat, openInApp = false) => {
    const busyKey = openInApp ? `${format}:open` : format;
    if (exporting) return;
    setExporting(busyKey);
    try {
      const res = await fetch("/api/video/export-project", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format,
          cardId,
          jobId,
          videoPath,
          title,
          openInApp,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || "Could not export project file");
        return;
      }

      const layerParts: string[] = [];
      if (data.cutCount > 1) layerParts.push(`${data.cutCount} cuts`);
      if (data.hasOverlayTrack) layerParts.push("graphics");
      if (data.hasMusicTrack) layerParts.push("music");
      const layerNote = layerParts.length ? ` (${layerParts.join(" + ")})` : "";

      if (openInApp && data.openedInApp) {
        onToast(
          `Opened "${data.projectTitle || data.filename}" in Bang On Pro${layerNote}`
        );
        return;
      }

      if (data.downloadUrl) {
        triggerDownload(data.downloadUrl, data.filename || "project-export");
      }

      const targetLabel =
        format === "premiere"
          ? "Premiere Pro"
          : format === "davinci"
          ? "DaVinci Resolve"
          : "Bang On Pro";
      onToast(`Exported ${targetLabel} project (${data.filename})${layerNote}`);
    } catch {
      onToast("Could not export project file");
    } finally {
      setExporting(null);
    }
  };

  const handOff = async (briefId: string) => {
    const legacy = bangOnKind === "legacy";
    const res = await fetch("/api/video/export-project", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ format: legacy ? "bangon" : "filmcraft", cardId, jobId, title, briefId, openInApp: bangOnKind !== null }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not export the handoff.");
    if (!data.openedInApp) {
      await fetch("/api/video/pick-local", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reveal", path: data.filePath }),
      }).catch(() => {});
    }
    onToast(legacy
      ? "Handed off to Bang On Pro. The brief is in the project folder."
      : `Saved ${data.filename} with the brief. In Bang On Pro, choose File > Import.`);
  };
  const handoffButton = jobId && (
    <button
      type="button"
      onClick={() => setReviewing(true)}
      className="inline-flex items-center justify-center gap-1 rounded-lg border border-[var(--color-border-emphasized)] bg-[var(--color-background-surface)] px-2.5 py-1.5 text-[11px] font-medium text-primary hover:bg-[var(--color-background-muted)]"
    >
      <ClipboardCheck className="h-3 w-3" /> Hand off to Bang On Pro with a brief
    </button>
  );
  const dialog = reviewing && jobId && (
    <BriefDialog jobId={jobId} cardId={cardId} close={() => setReviewing(false)} onApproved={handOff} />
  );

  if (compact) {
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {dialog}
        {handoffButton}
        {FORMATS.map((f) => (
          <button
            key={f.id}
            type="button"
            disabled={exporting !== null}
            onClick={() => handleExport(f.id, false)}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2.5 py-1.5 text-[11px] font-medium text-primary hover:border-[var(--color-border-emphasized)] disabled:opacity-50"
          >
            {exporting === f.id ? (
              <RefreshCw className="h-3 w-3 animate-spin" />
            ) : (
              <FileCode2 className="h-3 w-3 text-secondary" />
            )}
            <span>{f.label}</span>
            <span className="font-mono text-[10px] text-secondary">{f.ext}</span>
          </button>
        ))}
        {bangOnInstalled && (
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => handleExport("bangon", true)}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--color-border-emphasized)] bg-[var(--color-background-surface)] px-2.5 py-1.5 text-[11px] font-medium text-primary hover:bg-[var(--color-background-muted)] disabled:opacity-50"
          >
            {exporting === "bangon:open" ? (
              <RefreshCw className="h-3 w-3 animate-spin" />
            ) : (
              <ExternalLink className="h-3 w-3" />
            )}
            {exporting === "bangon:open"
              ? "Opening Bang On Pro..."
              : "Open in Bang On Pro"}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-2.5">
      {dialog}
      <div className="flex items-center justify-between px-0.5">
        <span className="text-[11px] font-medium uppercase tracking-wider text-secondary">
          Export Project File
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {FORMATS.map((f) => (
          <button
            key={f.id}
            type="button"
            disabled={exporting !== null}
            onClick={() => handleExport(f.id, false)}
            className="flex flex-col items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-background-surface)] px-2 py-2 text-center transition hover:border-[var(--color-border-emphasized)] disabled:opacity-50"
          >
            <span className="flex items-center gap-1 text-[11px] font-semibold text-primary">
              {exporting === f.id && (
                <RefreshCw className="h-3 w-3 animate-spin" />
              )}
              {f.label}
            </span>
            <span className="mt-0.5 font-mono text-[10px] text-secondary">
              {f.ext}
            </span>
          </button>
        ))}
      </div>
      {bangOnInstalled && (
        <button
          type="button"
          disabled={exporting !== null}
          onClick={() => handleExport("bangon", true)}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--color-border-emphasized)] bg-[var(--color-background-surface)] py-1.5 text-xs font-medium text-primary transition hover:bg-[var(--color-overlay-hover)] disabled:opacity-50"
        >
          {exporting === "bangon:open" ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <ExternalLink className="h-3.5 w-3.5" />
          )}
          {exporting === "bangon:open"
            ? "Opening Bang On Pro..."
            : "Open directly in Bang On Pro"}
        </button>
      )}
      {handoffButton}
    </div>
  );
}
