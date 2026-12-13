"use client";

import DirectPublish from "./DirectPublish";
import React, { useEffect, useState } from "react";
import {
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Film,
  FolderOpen,
  RefreshCw,
  Send,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { Badge, Button } from "@astryxdesign/core";
import { InstagramLogo, TikTokLogo, XLogo, YouTubeLogo } from "./SocialIcons";
import type { ContentCard, Platform, VideoJob } from "@/lib/types";

interface PublishTabProps {
  cards: ContentCard[];
  videoJobs?: VideoJob[];
  initialCardId?: string | null;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
  onOpenPlugins?: () => void;
  onRevealInFinder?: (path: string) => void;
}

interface PublishStatus {
  direct?: {
    tiktok: boolean;
    instagram: boolean;

  };
}

export default function PublishTab({
  cards,
  videoJobs = [],
  initialCardId,
  onRefresh,
  onToast,
  onOpenPlugins,
  onRevealInFinder,
}: PublishTabProps) {
  const [selectedId, setSelectedId] = useState<string>(
    initialCardId ||
      cards.find((c) => c.stage === "ready")?.id ||
      cards[0]?.id ||
      ""
  );
  const [platforms, setPlatforms] = useState<Platform[]>([
    "youtube",
    "instagram",
    "tiktok",
  ]);
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [scheduledFor, setScheduledFor] = useState(() => {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    tomorrow.setMinutes(0, 0, 0);
    return tomorrow.toISOString().slice(0, 16);
  });
  const [publishStatus, setPublishStatus] = useState<PublishStatus>({});
  const [customVideoPath, setCustomVideoPath] = useState("");
  const [directBusy, setDirectBusy] = useState(false);
  const [pathDraft, setPathDraft] = useState("");
  const [pickingVideo, setPickingVideo] = useState(false);
  const [submittingMode, setSubmittingMode] = useState<
    null | "local" | "tiktok-draft" | "instagram"
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (initialCardId) setSelectedId(initialCardId);
  }, [initialCardId]);

  useEffect(() => {
    fetch("/api/publish")
      .then((r) => r.json())
      .then((d: PublishStatus) => setPublishStatus(d))
      .catch(() => {});
  }, []);

  const card = cards.find((c) => c.id === selectedId) || cards[0] || null;
  const cardJob = card
    ? videoJobs.find((j) => j.cardId === card.id && j.outputVideoPath)
    : undefined;
  const videoPath =
    customVideoPath ||
    cardJob?.outputVideoPath ||
    card?.renderedVideoPath ||
    card?.footagePath ||
    "";
  const [selection, setSelection] = useState<{path: string; stamp?: string; bytes?: number; error?: string}>();
  const [reviewNumber, setReviewNumber] = useState(0);
  const review = selection?.path === videoPath ? selection : undefined;
  useEffect(() => {
    setSelection(undefined);
    if (!/\.mp4$/i.test(videoPath)) return;
    let current = true;
    fetch("/api/publishing/preview", {
      method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify({videoPath}),
    }).then(r => r.json()).then(result => {
      if (current) setSelection({...result, path:videoPath});
    }).catch(() => { if (current) setSelection({path:videoPath, error:"Could not check video."}); });
    return () => {current = false;};
  }, [videoPath, reviewNumber]);
  const videoStreamUrl = videoPath && (!/\.mp4$/i.test(videoPath) || review?.stamp)
    ? `/api/media/stream?path=${encodeURIComponent(videoPath)}` + (review?.stamp ? "&review=" + review.stamp : "")
    : null;

  useEffect(() => {
    if (card) {
      setTitle(card.publishTitle || card.title);
      setCaption(card.publishCaption || card.hook || "");
      setPlatforms(card.platforms);
      setCustomVideoPath("");
      setPathDraft("");
      if (card.scheduledFor) {
        setScheduledFor(card.scheduledFor.slice(0, 16));
      }
      setError(null);
      setSuccessMsg(null);
    }
  }, [card?.id]);

  const togglePlatform = (p: Platform) => {
    setPlatforms((prev) =>
      prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]
    );
  };

  const copyField = (key: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    onToast("Copied");
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const handlePickLocalVideo = async () => {
    setPickingVideo(true);
    setError(null);
    try {
      const res = await fetch("/api/video/pick-local", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "file",
          promptText: "Select MP4 video to publish",
        }),
      });
      const json = (await res.json()) as {
        canceled?: boolean;
        filePath?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || "Could not pick file");
      if (!json.canceled && json.filePath) {
        setCustomVideoPath(json.filePath);
        setReviewNumber(i => i + 1);
        onToast(`Attached ${json.filePath.split("/").pop()}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not attach video");
    } finally {
      setPickingVideo(false);
    }
  };

  const handlePublish = async (
    mode: "local" | "tiktok-draft" | "instagram"
  ) => {
    if (!card || submittingMode) return;
    setSubmittingMode(mode);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch("/api/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cardId: card.id,
          platforms,
          scheduledFor: new Date(scheduledFor).toISOString(),
          publishTitle: title,
          publishCaption: caption,
          mode,
          videoPath: videoPath || undefined,
        }),
      });
      const json = (await res.json()) as { error?: string; message?: string };
      if (!res.ok) throw new Error(json.error || "Publish failed");
      await onRefresh();
      const msg = json.message || "Saved to local calendar";
      setSuccessMsg(msg);
      onToast(msg);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to publish");
    } finally {
      setSubmittingMode(null);
    }
  };

  const scheduledCards = cards
    .filter((c) => c.stage === "scheduled" || c.scheduledFor)
    .sort((a, b) =>
      (a.scheduledFor || "").localeCompare(b.scheduledFor || "")
    );

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-lg font-semibold text-primary">Publish</h1>
          <Badge label="Direct Upload + Plan" variant="neutral" />
          {publishStatus.direct?.tiktok && (
            <Badge label="TikTok Linked" variant="success" />
          )}
          {publishStatus.direct?.instagram && (
            <Badge label="Instagram Linked" variant="success" />
          )}
        </div>
        {!publishStatus.direct?.tiktok && !publishStatus.direct?.instagram && onOpenPlugins && (
          <Button
            label="Connect Instagram & TikTok"
            variant="secondary"
            size="sm"
            icon={<ShieldCheck className="h-3.5 w-3.5" />}
            onClick={onOpenPlugins}
          />
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-[var(--color-text-error)]">
          {error}
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-[var(--color-text-success)]">
          {successMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Left: Full-Width Composer */}
        <div className="hud-panel space-y-5 rounded-2xl p-5 xl:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-primary">
              <Send className="h-4 w-4 text-primary" /> Stage &amp; Upload Post
            </h2>
            {card && (
              <select
                disabled={directBusy || submittingMode !== null}
                value={card.id}
                onChange={(e) => setSelectedId(e.target.value)}
                className="max-w-xs rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-1.5 text-xs font-medium text-primary outline-none focus:border-[var(--color-border-emphasized)]"
              >
                {cards.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            )}
          </div>

          {card ? (
            <>
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                {/* Video Preview Column */}
                <div className="space-y-2.5 lg:col-span-5">
                  <div className="overflow-hidden rounded-xl border border-[var(--color-border)] bg-black">
                    {videoStreamUrl ? (
                      <video
                        key={videoStreamUrl}
                        src={`${videoStreamUrl}#t=0.5`}
                        preload="metadata"
                        controls
                        className="max-h-[340px] w-full object-contain"
                      />
                    ) : (
                      <div className="flex h-60 flex-col items-center justify-center px-4 text-center text-xs text-secondary">
                        <Film className="mb-2 h-6 w-6 opacity-40" />
                        <span>{review?.error || (videoPath ? "Checking video…" : "No video attached yet.")}</span>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      label={pickingVideo ? "Opening..." : videoPath ? "Change Video" : "Attach Video"}
                      variant="secondary"
                      size="sm"
                      icon={<Upload className="h-3.5 w-3.5" />}
                      onClick={handlePickLocalVideo}
                      isDisabled={pickingVideo || directBusy || submittingMode !== null}
                    />
                    {videoPath && onRevealInFinder && (
                      <Button
                        label="Folder"
                        variant="secondary"
                        size="sm"
                        icon={<FolderOpen className="h-3.5 w-3.5" />}
                        onClick={() => onRevealInFinder(videoPath)}
                      />
                    )}
                  </div>
                  <details className="text-xs text-secondary">
                    <summary className="cursor-pointer">Use a local video path</summary>
                    <form className="mt-2 flex gap-1" onSubmit={event => {
                      event.preventDefault();
                      const file = pathDraft.trim().replace(/^"|"$/g, "");
                      if (file) { setCustomVideoPath(file); setReviewNumber(i => i + 1); setError(null); }
                    }}>
                      <input aria-label="Full local video path" value={pathDraft} onChange={event => setPathDraft(event.target.value)}
                        className="min-w-0 flex-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] p-2" placeholder="Full path to your MP4"/>
                      <button className="px-2 text-primary" disabled={!pathDraft.trim() || pickingVideo || directBusy || submittingMode !== null}>Attach</button>
                    </form>
                  </details>
                  {videoPath && <p className="break-all text-[11px] text-secondary">{videoPath.split(/[\\/]/).pop()}</p>}
                </div>

                {/* Fields Column */}
                <div className="space-y-4 lg:col-span-7">
                  <div>
                    <label className="mb-1.5 block text-xs text-secondary">
                      Content plan channels
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          ["youtube", "YouTube / Shorts", YouTubeLogo],
                          ["instagram", "Instagram Reels", InstagramLogo],
                          ["tiktok", "TikTok", TikTokLogo],
                          ["twitter", "X / Twitter", XLogo],
                        ] as const
                      ).map(([id, label, Logo]) => {
                        const active = platforms.includes(id);
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => togglePlatform(id)}
                            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                              active
                                ? "hud-panel-active text-primary"
                                : "border-[var(--color-border)] bg-[var(--color-background-muted)] text-secondary hover:text-primary"
                            }`}
                          >
                            <Logo size={16} /> {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="text-xs text-secondary">
                        Video Title
                      </label>
                      {title && (
                        <button
                          type="button"
                          onClick={() => copyField("title", title)}
                          className="inline-flex items-center gap-1 text-[11px] text-secondary hover:text-primary"
                        >
                          {copiedKey === "title" ? (
                            <Check className="h-3 w-3 text-[var(--color-text-success)]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          Copy
                        </button>
                      )}
                    </div>
                    <input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Video title"
                      className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3.5 py-2 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="text-xs text-secondary">
                        Caption &amp; Hashtags
                      </label>
                      {caption && (
                        <button
                          type="button"
                          onClick={() => copyField("caption", caption)}
                          className="inline-flex items-center gap-1 text-[11px] text-secondary hover:text-primary"
                        >
                          {copiedKey === "caption" ? (
                            <Check className="h-3 w-3 text-[var(--color-text-success)]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          Copy
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={5}
                      value={caption}
                      onChange={(e) => setCaption(e.target.value)}
                      placeholder="Write your caption and hashtags..."
                      className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3.5 text-xs leading-relaxed text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                    />
                  </div>

                  <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
                    <div>
                      <label className="mb-1 block text-xs text-secondary">
                        Target Date (Local Plan Only)
                      </label>
                      <input
                        type="datetime-local"
                        value={scheduledFor}
                        onChange={(e) => setScheduledFor(e.target.value)}
                        className="rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                      />
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Button
                        label={
                          submittingMode === "local"
                            ? "Saving..."
                            : "Save to Content Plan"
                        }
                        variant="secondary"
                        size="sm"
                        icon={<Calendar className="h-3.5 w-3.5" />}
                        onClick={() => handlePublish("local")}
                        isDisabled={directBusy || submittingMode !== null}
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Direct Platform Upload Actions */}
              <div className="border-t border-[var(--color-border)] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-semibold text-primary">
                      Direct Upload Now
                    </span>
                    <span className="ml-2 text-[11px] text-secondary">
                      Sends immediately (no scheduling)
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handlePublish("tiktok-draft")}
                      disabled={
                        directBusy || submittingMode !== null ||
                        !publishStatus.direct?.tiktok ||
                        !videoPath
                      }
                      className="inline-flex items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-1.5 text-xs font-medium text-primary transition hover:border-[var(--color-border-emphasized)] disabled:opacity-40"
                    >
                      <TikTokLogo size={15} />
                      {submittingMode === "tiktok-draft"
                        ? "Uploading MP4..."
                        : "Send MP4 to TikTok Drafts"}
                    </button>

                    <button
                      type="button"
                      onClick={() => handlePublish("instagram")}
                      disabled={
                        directBusy || submittingMode !== null ||
                        !publishStatus.direct?.instagram ||
                        !videoPath
                      }
                      className="inline-flex items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-1.5 text-xs font-medium text-primary transition hover:border-[var(--color-border-emphasized)] disabled:opacity-40"
                    >
                      <InstagramLogo size={15} />
                      {submittingMode === "instagram"
                        ? "Publishing Reel..."
                        : "Publish MP4 to Instagram Reels"}
                    </button>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <p className="text-xs text-secondary">Create a project to attach a video. You can connect your accounts below.</p>
          )}
          <DirectPublish key={card?.id || "setup"} card={card} videoPath={videoPath} title={title} caption={caption}
            stamp={review?.stamp} bytes={review?.bytes}
            busy={directBusy || pickingVideo || submittingMode !== null} setBusy={setDirectBusy} onRefresh={onRefresh} />
        </div>

        {/* Right: Scheduled Queue */}
        <div className="hud-panel rounded-2xl p-5 xl:col-span-4">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-primary">
              <Clock className="h-4 w-4 text-primary" />{" "}
              Content Plan
            </h2>
            {scheduledCards.length > 0 && (
              <Badge label={String(scheduledCards.length)} variant="neutral" />
            )}
          </div>
          <div className="mt-3.5 space-y-2.5">
            {scheduledCards.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--color-border)] py-10 text-center text-xs text-secondary">
                No videos scheduled yet.
              </div>
            ) : (
              scheduledCards.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedId(c.id)}
                  className={`w-full rounded-xl border p-3.5 text-left transition ${
                    card?.id === c.id
                      ? "hud-panel-active"
                      : "border-[var(--color-border)] bg-[var(--color-background-muted)] hover:border-[var(--color-border-emphasized)]"
                  }`}
                >
                  <div className="text-xs font-semibold text-primary">
                    {c.publishTitle || c.title}
                  </div>
                  {c.scheduledFor && (
                    <div className="mt-1 font-mono text-[11px] text-secondary">
                      {new Date(c.scheduledFor).toLocaleString()}
                    </div>
                  )}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {c.platforms.map((p) => (
                      <span
                        key={p}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-background-surface)] px-1.5 py-0.5 text-[10px] font-medium capitalize text-primary"
                      >
                        {p === "youtube" ? (
                          <YouTubeLogo size={12} />
                        ) : p === "instagram" ? (
                          <InstagramLogo size={12} />
                        ) : p === "twitter" ? (
                          <XLogo size={12} />
                        ) : (
                          <TikTokLogo size={12} />
                        )}
                        {p === "twitter" ? "X" : p}
                      </span>
                    ))}
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
