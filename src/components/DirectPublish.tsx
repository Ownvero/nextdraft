"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ExternalLink, Loader2 } from "lucide-react";
import { YouTubeLogo, XLogo } from "./SocialIcons";
import type { ContentCard } from "@/lib/types";

type Provider = "youtube" | "x";
type Connection = {
  connected: boolean;
  channel?: string;
  account?: string;
  connectionId?: string;
  redirectUri: string;
};
const field =
  "w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] p-2 text-xs text-primary";
const action =
  "hud-cta inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-40";
const link = "font-medium text-primary underline underline-offset-2";

interface Props {
  card: ContentCard | null;
  title: string;
  caption: string;
  videoPath: string;
  stamp?: string;
  bytes?: number;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onRefresh: () => Promise<void>;
}

async function request(url: string, method = "GET", payload?: object) {
  const response = await fetch(url, {
    method,
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed. Check your connection.");
  return data;
}

function Destination({
  provider,
  card,
  title,
  caption,
  videoPath,
  stamp,
  bytes: fileBytes,
  busy,
  setBusy,
  onRefresh,
}: Props & { provider: Provider }) {
  const youtube = provider === "youtube";
  const label = youtube ? "YouTube" : "X / Twitter";
  const endpoint = "/api/publishing/" + provider;
  const [connection, setConnection] = useState<Connection>();
  const [clientId, setClientId] = useState("");
  const [secret, setSecret] = useState("");
  const [authLink, setAuthLink] = useState("");
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [open, setOpen] = useState(false);
  const [privacy, setPrivacy] = useState("private");
  const [audience, setAudience] = useState("");
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<{ url: string; message: string }>();
  const account = connection?.channel || connection?.account || label;
  const post = text ?? (caption || title);
  const bytes = new TextEncoder().encode(caption).length;
  const refresh = useCallback(async () => {
    try {
      const status: Connection = await request(endpoint);
      setConnection(status);
      if (status.connected) setAuthLink("");
    } catch {
      setError("Could not check the account. Reopen this panel to retry.");
    }
  }, [endpoint]);
  useEffect(() => {
    void refresh();
  }, [refresh, open]);
  useEffect(() => {
    if (!authLink) return;
    const interval = setInterval(refresh, 3000);
    const timeout = setTimeout(() => clearInterval(interval), 300000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(interval);
      clearTimeout(timeout);
      window.removeEventListener("focus", refresh);
    };
  }, [authLink, refresh]);

  useEffect(() => {
    if (!sending) return;
    let current = true;
    const interval = setInterval(async () => {
      try {
        const transfers: { provider: Provider; cardId: string; percent: number }[] =
          await request("/api/publishing/send");
        const transfer = transfers.find((t) => t.provider === provider && t.cardId === card?.id);
        if (current && transfer) setProgress(transfer.percent);
      } catch {
        /* A polling failure does not mean the upload failed. */
      }
    }, 1500);
    return () => {
      current = false;
      clearInterval(interval);
    };
  }, [sending, provider, card?.id]);

  async function connect(disconnect = false) {
    if (
      disconnect &&
      connection?.connected &&
      !window.confirm("Remove publishing access for " + account + " from this installation?")
    )
      return;
    setLoading(true);
    setError("");
    setAuthLink("");
    try {
      if (disconnect) {
        await request(endpoint, "DELETE");
        setSecret("");
        setClientId("");
        setReceipt(undefined);
        await refresh();
      } else {
        const data = await request(endpoint, "POST", {
          clientId: clientId.trim(),
          ...(youtube ? { clientSecret: secret.trim() } : {}),
        });
        setSecret("");
        setAuthLink(data.url);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Connection failed.");
    } finally {
      setLoading(false);
    }
  }

  const problem = !card
    ? "Create a project first."
    : !videoPath || !/\.mp4$/i.test(videoPath)
      ? "Attach an MP4 above to continue."
      : !stamp
        ? "Waiting for a valid MP4 preview."
        : !youtube && fileBytes && fileBytes > 512 * 1024 * 1024
          ? "X requires a video of 512 MB or less."
          : youtube &&
              (!title.trim() ||
                Array.from(title.trim()).length > 100 ||
                /[<>]/.test(title + caption) ||
                bytes > 5000)
            ? "Check the title (1–100 characters) and description (up to 5,000 bytes). Remove angle brackets."
            : youtube && !audience
              ? "Choose the audience for this video."
              : !youtube && Array.from(post.trim()).length > 280
                ? "Shorten the post to 280 characters or fewer."
                : "";

  async function send() {
    if (busy || problem || !connection?.connectionId || !card) return;
    const video = videoPath.split(/[\\/]/).pop();
    const summary = youtube
      ? "Upload to YouTube now?\n" +
        account +
        " · " +
        privacy +
        " · " +
        (audience === "yes" ? "Made for kids" : "Not made for kids") +
        "\n" +
        title
      : "Post this video on X now as " + account + "? This can use X API credits.\n" + post.trim();
    if (!window.confirm(summary + "\n\n" + video)) return;
    setProgress(null);
    setSending(true);
    setBusy(true);
    setError("");
    setReceipt(undefined);
    try {
      const data = await request("/api/publishing/send", "POST", {
        confirmed: true,
        stamp,
        connectionId: connection.connectionId,
        provider,
        cardId: card.id,
        videoPath,
        ...(youtube
          ? { title, description: caption, privacy, madeForKids: audience === "yes" }
          : { text: post }),
      });
      const message = youtube
        ? "Uploaded to YouTube (" + data.visibility + "). Processing may continue."
        : "Posted on X.";
      setReceipt({
        url: data.url,
        message: message + (data.recorded ? "" : " Copy this link. Local history could not be saved."),
      });
      void onRefresh().catch(() => {});
    } catch (e) {
      setError(
        (e instanceof Error ? e.message : "Connection interrupted.") +
          " Check the account before retrying.",
      );
    } finally {
      setSending(false);
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-[var(--color-border)] text-xs text-secondary">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2.5 p-3 text-left"
      >
        {youtube ? <YouTubeLogo size={18} /> : <XLogo size={18} />}
        <strong className="text-primary">{label}</strong>
        <span className="ml-auto truncate">
          {sending ? "Uploading…" : connection?.connected ? account : "Connect to publish"}
        </span>
        <ChevronDown size={15} className={open ? "rotate-180" : ""} />
      </button>
      {open && (
        <div className="space-y-3 px-3 pb-3 leading-relaxed">
          {connection && !connection.connected && (
            <>
              <p>
                Publishing uses separate permissions from analytics. Credentials stay in your local
                installation and are shared with {youtube ? "Google" : "X"} for authorisation.
              </p>
              <p>
                {youtube ? (
                  <>
                    Enable YouTube Data API v3 in{" "}
                    <a
                      className={link}
                      href="https://console.cloud.google.com/apis/credentials"
                      target="_blank"
                      rel="noreferrer"
                    >
                      Google Cloud
                    </a>
                    . Create a Web application OAuth client.
                  </>
                ) : (
                  <>
                    Create a Native App with read and write access in the{" "}
                    <a className={link} href="https://console.x.com/" target="_blank" rel="noreferrer">
                      X Developer Console
                    </a>
                    . API credits may be required.
                  </>
                )}{" "}
                Register this exact callback URL.
              </p>
              <input
                readOnly
                aria-label={label + " callback URL"}
                className={field}
                value={connection.redirectUri}
                onFocus={(e) => e.currentTarget.select()}
              />
              <input
                disabled={!!authLink}
                autoComplete="off"
                aria-label={label + " client ID"}
                className={field}
                placeholder="OAuth client ID"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
              />
              {youtube && !authLink && (
                <input
                  autoComplete="new-password"
                  type="password"
                  aria-label="Google client secret"
                  className={field}
                  placeholder="OAuth client secret"
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                />
              )}
              <div className="flex flex-wrap items-center gap-3">
                {authLink && (
                  <a href={authLink} target="_blank" rel="noreferrer" className={action}>
                    Authorise {label} <ExternalLink size={13} />
                  </a>
                )}
                {!authLink && (
                  <button
                    type="button"
                    className={action}
                    disabled={loading || !clientId.trim() || (youtube && !secret.trim())}
                    onClick={() => connect()}
                  >
                    {loading ? "Preparing…" : "Create sign-in link"}
                  </button>
                )}
                {authLink && (
                  <button type="button" className={link} onClick={refresh}>
                    Check connection
                  </button>
                )}
                {authLink && (
                  <button type="button" className={link} onClick={() => connect(true)}>
                    Cancel sign-in
                  </button>
                )}
              </div>
            </>
          )}
          {connection?.connected && (
            <>
              {youtube ? (
                <>
                  <p>
                    The title and caption above become your YouTube title and description.{" "}
                    {bytes.toLocaleString()} / 5,000 bytes used.
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <label>
                      Visibility
                      <select
                        className={field}
                        value={privacy}
                        onChange={(e) => setPrivacy(e.target.value)}
                      >
                        <option value="private">Private</option>
                        <option value="unlisted">Unlisted</option>
                        <option value="public">Public</option>
                      </select>
                    </label>
                    <label>
                      Made for kids?
                      <select
                        className={field}
                        value={audience}
                        onChange={(e) => setAudience(e.target.value)}
                      >
                        <option value="">Choose audience</option>
                        <option value="yes">Yes, made for kids</option>
                        <option value="no">No, not made for kids</option>
                      </select>
                    </label>
                  </div>
                  <p>
                    Only upload content you have the rights to share. Review the{" "}
                    <a
                      className={link}
                      target="_blank"
                      rel="noreferrer"
                      href="https://www.youtube.com/t/terms"
                    >
                      YouTube Terms of Service
                    </a>{" "}
                    and{" "}
                    <a
                      className={link}
                      target="_blank"
                      rel="noreferrer"
                      href="https://www.youtube.com/howyoutubeworks/policies/community-guidelines/"
                    >
                      Community Guidelines
                    </a>
                    .
                  </p>
                </>
              ) : (
                <>
                  <label className="block">
                    Post text
                    <textarea
                      className={field}
                      rows={3}
                      value={post}
                      onChange={(e) => setText(e.target.value)}
                    />
                  </label>
                  <p>
                    {Array.from(post.trim()).length} / 280 characters · MP4 up to 512 MB. X counts links
                    and some characters differently. Posting can use API credits.
                  </p>
                </>
              )}
              {sending && progress !== null && (
                <div role="status">
                  <progress className="w-full" value={progress} max={100} />
                  {progress === 100 ? "Processing video…" : progress + "% uploaded"}
                </div>
              )}
              {problem && <p>{problem}</p>}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  className={action}
                  disabled={busy || loading || !!problem || !connection.connectionId}
                  onClick={send}
                >
                  {sending ? (
                    <>
                      <Loader2 className="animate-spin" size={14} /> Keep this tab open…
                    </>
                  ) : youtube ? (
                    "Review YouTube upload"
                  ) : (
                    "Review X post"
                  )}
                </button>
                <button
                  className={link}
                  type="button"
                  disabled={busy || loading}
                  onClick={() => connect(true)}
                >
                  Disconnect
                </button>
              </div>
            </>
          )}
          {error && (
            <p role="alert" className="text-[var(--color-text-error)]">
              {error}
            </p>
          )}
          {receipt && (
            <p role="status">
              {receipt.message}{" "}
              <a className={link} target="_blank" rel="noreferrer" href={receipt.url}>
                View on {label}
              </a>
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export default function DirectPublish(props: Props) {
  return (
    <div className="mt-3 space-y-2">
      <Destination {...props} provider="youtube" />
      <Destination {...props} provider="x" />
      {!!props.card?.uploads?.length && (
        <details className="text-xs text-secondary">
          <summary className="cursor-pointer py-1">Upload history ({props.card.uploads.length})</summary>
          {props.card.uploads.map((item) => (
            <div key={item.provider + item.id} className="flex items-center justify-between py-1">
              <a
                className={link}
                href={
                  (item.provider === "youtube" ? "https://youtu.be/" : "https://x.com/i/status/") +
                  encodeURIComponent(item.id)
                }
                target="_blank"
                rel="noreferrer"
              >
                {item.provider === "youtube" ? "YouTube · " + item.visibility : "X / Twitter"}
              </a>
              <span>{new Date(item.createdAt).toLocaleString()}</span>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}
