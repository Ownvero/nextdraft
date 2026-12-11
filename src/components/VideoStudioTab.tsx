"use client";

import { defaultExportResolution, exportResolutions, isExportResolution } from "@/lib/export-resolution";
import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Download,
  FileCode2,
  FileText,
  Film,
  FolderOpen,
  RefreshCw,
  Scissors,
  Sparkles,
  Subtitles,
  Upload,
  Wand2,
} from "lucide-react";
import type { ContentCard, SpeechSegment } from "@/lib/types";

interface VideoStudioTabProps {
  cards: ContentCard[];
  initialCardId?: string | null;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
  onGoToPublish: (cardId: string) => void;
}

function formatSec(sec?: number): string {
  if (!sec || !Number.isFinite(sec)) return "0.0s";
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1);
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function formatBytes(bytes?: number): string {
  if (!bytes) return "0 MB";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function VideoStudioTab({
  cards,
  initialCardId,
  onRefresh,
  onToast,
  onGoToPublish,
}: VideoStudioTabProps) {
  const [selectedId, setSelectedId] = useState<string>(
    initialCardId || cards[0]?.id || ""
  );
  const [pathInput, setPathInput] = useState<string>("");
  const [uploading, setUploading] = useState(false);
  const [pickingFinder, setPickingFinder] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [probing, setProbing] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [planningAi, setPlanningAi] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detectedSegments, setDetectedSegments] = useState<SpeechSegment[]>([]);
  const [estimatedRemoved, setEstimatedRemoved] = useState<number | null>(null);
  const [renderVersion, setRenderVersion] = useState<number>(Date.now());

  // Edit controls
  const [trimSilences, setTrimSilences] = useState(true);
  const [silenceDb, setSilenceDb] = useState(-32);
  const [minSilenceSec, setMinSilenceSec] = useState(0.35);
  const [aspectMode, setAspectMode] = useState<
    "original" | "vertical-crop" | "vertical-blur"
  >("original");
  const [exportResolution, setExportResolution] = useState(defaultExportResolution);
  const [burnCaptions, setBurnCaptions] = useState(true);
  const [captionStyle, setCaptionStyle] = useState<
    "bold-yellow" | "creator-indigo" | "clean-white"
  >("bold-yellow");

  useEffect(() => {
    if (initialCardId) setSelectedId(initialCardId);
  }, [initialCardId]);

  const card = cards.find((c) => c.id === selectedId) || cards[0] || null;

  useEffect(() => {
    if (card) {
      setPathInput(card.footagePath || "");
      setDetectedSegments([]);
      setEstimatedRemoved(null);
      setError(null);
    }
  }, [card?.id, card?.footagePath]);

  const handlePickFromFinder = async () => {
    if (!card) return;
    setPickingFinder(true);
    setError(null);
    try {
      const res = await fetch("/api/video/pick-local", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cardId: card.id,
          silenceDb,
          minSilenceSec,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "File picker failed");
      if (json.canceled) return;
      setPathInput(json.filePath);
      setDetectedSegments(json.segments || []);
      setEstimatedRemoved(json.estimatedRemoved ?? 0);
      await onRefresh();
      onToast(
        `Linked from your computer (${formatSec(json.videoMeta?.duration)}, ${formatBytes(
          json.videoMeta?.sizeBytes
        )}) - zero copy!`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "File picker failed");
    } finally {
      setPickingFinder(false);
    }
  };

  const handleFileUpload = async (file: File) => {
    if (!card) return;
    setUploading(true);
    setError(null);
    try {
      // Stream binary directly so 300MB–2GB+ files upload smoothly without hitting formData caps
      const url = `/api/video/upload?cardId=${encodeURIComponent(
        card.id
      )}&filename=${encodeURIComponent(file.name)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: file,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Upload failed");
      setPathInput(json.filePath);
      await onRefresh();
      onToast(`Uploaded ${file.name} (${formatSec(json.videoMeta?.duration)})`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const handleProbePath = async () => {
    const cleanPath = pathInput.trim().replace(/^['"]|['"]$/g, "");
    if (!card || !cleanPath) return;
    setProbing(true);
    setError(null);
    try {
      const res = await fetch("/api/video/probe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cardId: card.id,
          filePath: cleanPath,
          silenceDb,
          minSilenceSec,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not analyze file");
      setDetectedSegments(json.segments || []);
      setEstimatedRemoved(json.estimatedRemoved ?? 0);
      await onRefresh();
      onToast(
        `Analyzed: ${json.segments?.length || 1} speech clips (${json.estimatedRemoved}s silence found)`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Analysis failed");
    } finally {
      setProbing(false);
    }
  };

  const handleRender = async () => {
    if (!card) return;
    const input = (pathInput || card.footagePath || "").trim();
    if (!input) {
      setError("Upload a video or paste a local file path first.");
      return;
    }
    setRendering(true);
    setError(null);
    try {
      const res = await fetch("/api/video/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cardId: card.id,
          inputPath: input,
          trimSilences,
          silenceDb,
          minSilenceSec,
          paddingSec: 0.08,
          aspectMode,
          exportResolution,
          burnCaptions,
          captionStyle,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Render failed");
      setDetectedSegments(json.segments || []);
      setRenderVersion(Date.now());
      await onRefresh();
      onToast(
        `Rendered! Cut ${json.stats?.removedSeconds ?? 0}s dead air${
          json.stats?.captionsBurned
            ? ` + ${json.stats.captionCount} captions`
            : ""
        }`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Render failed");
    } finally {
      setRendering(false);
    }
  };

  const handleAiEditPlan = async () => {
    if (!card) return;
    setPlanningAi(true);
    setError(null);
    try {
      const metaText = card.videoMeta
        ? `Video: ${card.videoMeta.width}x${card.videoMeta.height}, ${card.videoMeta.fps}fps, ${card.videoMeta.duration}s.`
        : "No video probed yet.";
      const prompt = `Create a tight edit & motion-graphics plan for "${card.title}". ${metaText} Transcript/Script: ${(
        card.transcript ||
        card.script ||
        card.hook
      ).slice(0, 1500)}`;

      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, role: "editor", cardId: card.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Video Editor Agent failed");

      await fetch("/api/cards", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: card.id,
          editNotes: json.replyMessage?.content || card.editNotes,
        }),
      });
      await onRefresh();
      onToast("Video Editor Agent updated edit & motion-graphics notes");
    } catch (err) {
      setError(err instanceof Error ? err.message : "AI plan failed");
    } finally {
      setPlanningAi(false);
    }
  };

  if (!card) {
    return (
      <div className="mx-auto max-w-3xl rounded-xl border border-zinc-800 bg-[#121216] p-8 text-center text-sm text-zinc-400">
        Create a video card in your Content Pipeline first to open it in Video
        Studio.
      </div>
    );
  }

  const rawStreamUrl = card.footagePath
    ? `/api/media/stream?path=${encodeURIComponent(card.footagePath)}`
    : null;
  const editedStreamUrl = card.renderedVideoPath
    ? `/api/media/stream?path=${encodeURIComponent(
        card.renderedVideoPath
      )}&v=${renderVersion}`
    : null;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Card Selector + Quick Status */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-[#121216] p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-indigo-300">
            <Film className="h-4 w-4" /> Active Project:
          </div>
          <select
            value={card.id}
            onChange={(e) => setSelectedId(e.target.value)}
            className="min-w-[260px] rounded-lg border border-zinc-700 bg-[#09090b] px-3 py-1.5 text-xs font-medium text-zinc-100"
          >
            {cards.map((c) => (
              <option key={c.id} value={c.id}>
                [{c.stage.toUpperCase()}] {c.title}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleAiEditPlan}
            disabled={planningAi}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50"
          >
            {planningAi ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            AI Motion &amp; Cut Plan (Opus)
          </button>
          {card.renderedVideoPath && (
            <button
              onClick={() => onGoToPublish(card.id)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> Ready to Schedule →
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Footage Loader + Controls Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Left: Upload or Link Footage */}
        <div className="space-y-4 rounded-xl border border-zinc-800 bg-[#121216] p-5">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Upload className="h-4 w-4 text-indigo-400" /> 1. Raw Footage
          </h2>

          <button
            type="button"
            onClick={handlePickFromFinder}
            disabled={pickingFinder || uploading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-indigo-600/20 transition hover:bg-indigo-500 disabled:opacity-50"
          >
            {pickingFinder ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin" /> Waiting for
                file picker...
              </>
            ) : (
              <>
                <FolderOpen className="h-4 w-4" /> Pick Video From Your Computer
                (Instant · Any Size)
              </>
            )}
          </button>

          <label
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDragging(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDragging(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) handleFileUpload(file);
            }}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-4 text-center transition ${
              isDragging
                ? "border-indigo-400 bg-indigo-500/15"
                : "border-zinc-700 bg-[#0b0b0e] hover:border-indigo-500/60"
            }`}
          >
            <Upload className="h-5 w-5 text-zinc-500" />
            <span className="mt-1.5 text-xs font-medium text-zinc-200">
              {uploading
                ? "Streaming video to Creator HQ..."
                : isDragging
                ? "Drop video here!"
                : "Or Drag & Drop / Click to Upload"}
            </span>
            <span className="mt-0.5 text-[11px] text-zinc-500">
              Supports 300MB–2GB+ MP4 / MOV locally
            </span>
            <input
              type="file"
              accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.mkv"
              className="hidden"
              disabled={uploading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFileUpload(file);
              }}
            />
          </label>

          <div>
            <label className="mb-1 block text-[11px] text-zinc-400">
              Or link an existing local file path (instant, no copy):
            </label>
            <div className="flex gap-1.5">
              <div className="flex flex-1 items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#09090b] px-2.5 py-1.5">
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                <input
                  value={pathInput}
                  onChange={(e) => setPathInput(e.target.value)}
                  placeholder="/Users/you/Downloads/clip.mp4"
                  className="w-full bg-transparent font-mono text-[11px] text-zinc-200 outline-none"
                />
              </div>
              <button
                onClick={handleProbePath}
                disabled={probing || !pathInput.trim()}
                className="rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
              >
                {probing ? "..." : "Analyze"}
              </button>
            </div>
          </div>

          {card.videoMeta && (
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-zinc-800/80 bg-[#0b0b0e] p-3 text-[11px]">
              <div>
                <span className="text-zinc-500">Duration:</span>{" "}
                <span className="font-mono text-zinc-200">
                  {formatSec(card.videoMeta.duration)}
                </span>
              </div>
              <div>
                <span className="text-zinc-500">Resolution:</span>{" "}
                <span className="font-mono text-zinc-200">
                  {card.videoMeta.width}×{card.videoMeta.height}
                </span>
              </div>
              <div>
                <span className="text-zinc-500">Frame Rate:</span>{" "}
                <span className="font-mono text-zinc-200">
                  {card.videoMeta.fps} fps
                </span>
              </div>
              <div>
                <span className="text-zinc-500">Size:</span>{" "}
                <span className="font-mono text-zinc-200">
                  {formatBytes(card.videoMeta.sizeBytes)}
                </span>
              </div>
            </div>
          )}

          {estimatedRemoved !== null && (
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
              Detected <strong>{detectedSegments.length} speech clips</strong> ·{" "}
              <strong>{estimatedRemoved}s</strong> of dead air ready to trim.
            </div>
          )}
        </div>

        {/* Middle & Right: Real FFmpeg + Whisper Edit Pipeline Controls */}
        <div className="space-y-4 rounded-xl border border-zinc-800 bg-[#121216] p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
              <Scissors className="h-4 w-4 text-indigo-400" /> 2. Automated Local
              Edit Pipeline (FFmpeg + Whisper · $0.00)
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Silence Removal */}
            <div className="rounded-xl border border-zinc-800/80 bg-[#0b0b0e] p-3.5">
              <label className="flex cursor-pointer items-center justify-between text-xs font-medium text-zinc-200">
                <span>Auto-Cut Dead Air &amp; Silences</span>
                <input
                  type="checkbox"
                  checked={trimSilences}
                  onChange={(e) => setTrimSilences(e.target.checked)}
                  className="h-4 w-4 accent-indigo-600"
                />
              </label>
              {trimSilences && (
                <div className="mt-3 space-y-2.5 text-[11px] text-zinc-400">
                  <div>
                    <div className="flex justify-between">
                      <span>Silence Threshold</span>
                      <span className="font-mono text-zinc-200">
                        {silenceDb} dB
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-48}
                      max={-18}
                      step={1}
                      value={silenceDb}
                      onChange={(e) => setSilenceDb(Number(e.target.value))}
                      className="mt-1 w-full accent-indigo-500"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between">
                      <span>Min Pause to Cut</span>
                      <span className="font-mono text-zinc-200">
                        {minSilenceSec.toFixed(2)}s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={1.2}
                      step={0.05}
                      value={minSilenceSec}
                      onChange={(e) => setMinSilenceSec(Number(e.target.value))}
                      className="mt-1 w-full accent-indigo-500"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Framing & Captions */}
            <div className="space-y-3 rounded-xl border border-zinc-800/80 bg-[#0b0b0e] p-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-200">
                  Output Format / Reframe
                </label>
                <select
                  value={aspectMode}
                  onChange={(e) =>
                    setAspectMode(
                      e.target.value as
                        | "original"
                        | "vertical-crop"
                        | "vertical-blur"
                    )
                  }
                  className="w-full rounded-lg border border-zinc-800 bg-[#121216] px-2.5 py-1.5 text-xs text-zinc-200"
                >
                  <option value="original">Keep source framing</option>
                  <option value="vertical-crop">
                    9:16 Vertical Center Crop (Reels / Shorts / TikTok)
                  </option>
                  <option value="vertical-blur">
                    9:16 Vertical Blurred BG (Best for 16:9 Clips)
                  </option>
                </select>
              </div>

              <label className="block text-xs font-medium text-zinc-200">
                Export resolution
                <select
                  value={exportResolution}
                  disabled={rendering}
                  onChange={(event) => {
                    if (isExportResolution(event.target.value)) setExportResolution(event.target.value);
                  }}
                  className="mt-1 w-full rounded-lg border border-zinc-800 bg-[#121216] px-2.5 py-1.5 text-xs text-zinc-200"
                >
                  {Object.keys(exportResolutions).map((value) => (
                    <option key={value} value={value}>{value === "4k" ? "4K UHD" : value}</option>
                  ))}
                </select>
              </label>

              <div className="border-t border-zinc-800/80 pt-2.5">
                <label className="flex cursor-pointer items-center justify-between text-xs font-medium text-zinc-200">
                  <span className="flex items-center gap-1.5">
                    <Subtitles className="h-3.5 w-3.5 text-indigo-400" />
                    Burn Auto-Captions (Local Whisper)
                  </span>
                  <input
                    type="checkbox"
                    checked={burnCaptions}
                    onChange={(e) => setBurnCaptions(e.target.checked)}
                    className="h-4 w-4 accent-indigo-600"
                  />
                </label>
                {burnCaptions && (
                  <select
                    value={captionStyle}
                    onChange={(e) =>
                      setCaptionStyle(
                        e.target.value as
                          | "bold-yellow"
                          | "creator-indigo"
                          | "clean-white"
                      )
                    }
                    className="mt-2 w-full rounded-lg border border-zinc-800 bg-[#121216] px-2.5 py-1.5 text-xs text-zinc-200"
                  >
                    <option value="bold-yellow">
                      Bold Yellow + Black Outline (Viral Shorts)
                    </option>
                    <option value="creator-indigo">
                      Creator Indigo Pill (Modern SaaS/Tech)
                    </option>
                    <option value="clean-white">
                      Clean White + Dark Bar (Minimal)
                    </option>
                  </select>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              onClick={handleRender}
              disabled={rendering || !pathInput.trim()}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-indigo-600/20 transition hover:bg-indigo-500 disabled:opacity-40"
            >
              {rendering ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" /> Rendering Rough
                  Cut + Captions + Premiere XML...
                </>
              ) : (
                <>
                  <Wand2 className="h-4 w-4" /> Render Edited Video + Premiere
                  XML
                </>
              )}
            </button>

            {card.lastRenderStats && (
              <div className="text-xs text-emerald-300">
                {formatSec(card.lastRenderStats.originalDuration)} →{" "}
                <strong>{formatSec(card.lastRenderStats.editedDuration)}</strong>{" "}
                (cut {card.lastRenderStats.removedSeconds}s ·{" "}
                {card.lastRenderStats.segmentsKept} clips
                {card.lastRenderStats.captionsBurned
                  ? ` · ${card.lastRenderStats.captionCount} captions via ${card.lastRenderStats.transcriptionSource}`
                  : ""}
                )
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Before / After Preview Players + Exports */}
      {(rawStreamUrl || editedStreamUrl) && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Raw Footage Preview */}
          <div className="rounded-xl border border-zinc-800 bg-[#121216] p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Before - Raw Footage
              </span>
              {card.videoMeta && (
                <span className="font-mono text-[11px] text-zinc-500">
                  {formatSec(card.videoMeta.duration)}
                </span>
              )}
            </div>
            {rawStreamUrl ? (
              <video
                key={rawStreamUrl}
                src={rawStreamUrl}
                controls
                className="max-h-[420px] w-full rounded-lg bg-black object-contain"
              />
            ) : (
              <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-zinc-800 text-xs text-zinc-600">
                No raw footage linked yet
              </div>
            )}
          </div>

          {/* Edited Output Preview */}
          <div className="rounded-xl border border-indigo-500/30 bg-[#121216] p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                After - Creator HQ Edited Output
              </span>
              {card.lastRenderStats && (
                <span className="font-mono text-[11px] text-emerald-400">
                  {formatSec(card.lastRenderStats.editedDuration)}
                </span>
              )}
            </div>
            {editedStreamUrl ? (
              <>
                <video
                  key={editedStreamUrl}
                  src={editedStreamUrl}
                  controls
                  className="max-h-[420px] w-full rounded-lg bg-black object-contain"
                />
                <div className="mt-3.5 flex flex-wrap gap-2">
                  <a
                    href={`/api/media/stream?path=${encodeURIComponent(
                      card.renderedVideoPath || ""
                    )}&download=1`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                  >
                    <Download className="h-3.5 w-3.5" /> Download Edited MP4
                  </a>
                  {card.premiereXmlPath && (
                    <a
                      href={`/api/media/stream?path=${encodeURIComponent(
                        card.premiereXmlPath
                      )}&download=1`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-purple-500/40 bg-purple-500/15 px-3 py-1.5 text-xs font-medium text-purple-200 hover:bg-purple-500/25"
                    >
                      <FileCode2 className="h-3.5 w-3.5" /> Export Premiere Pro
                      (.xml)
                    </a>
                  )}
                  {card.srtPath && (
                    <a
                      href={`/api/media/stream?path=${encodeURIComponent(
                        card.srtPath
                      )}&download=1`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                    >
                      <FileText className="h-3.5 w-3.5" /> Download Captions
                      (.srt)
                    </a>
                  )}
                </div>
              </>
            ) : (
              <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-zinc-800 text-xs text-zinc-500">
                Click &ldquo;Render Edited Video&rdquo; to preview your cut here
              </div>
            )}
          </div>
        </div>
      )}

      {/* Transcript + AI Edit Notes */}
      {(card.transcript || card.editNotes) && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {card.transcript && (
            <div className="rounded-xl border border-zinc-800 bg-[#121216] p-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Auto-Generated Transcript (Local Whisper)
              </div>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-zinc-300">
                {card.transcript}
              </p>
            </div>
          )}
          {card.editNotes && (
            <div className="rounded-xl border border-zinc-800 bg-[#121216] p-4">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-amber-300">
                Video Editor Agent Notes &amp; Motion Graphics Plan
              </div>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-zinc-300">
                {card.editNotes}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
