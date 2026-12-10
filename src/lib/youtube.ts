import { readDb } from "./store";
import { scrubSecretsFromText } from "./redact";

export interface YouTubeProfile {
  title: string;
  handle: string;
  channelUrl: string;
  subscriberCount?: number;
  subscriberText?: string;
  videoCount?: number;
  videoCountText?: string;
}

export interface YouTubeSyncResult {
  connected: boolean;
  handle: string;
  channelUrl: string;
  profile?: YouTubeProfile;
  error?: string;
}

function parseCompactCount(text: string): number | undefined {
  const match = text.replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*([KMB])?/i);
  if (!match) return undefined;
  const num = Number.parseFloat(match[1]);
  if (!Number.isFinite(num)) return undefined;
  const suffix = (match[2] || "").toUpperCase();
  if (suffix === "K") return Math.round(num * 1_000);
  if (suffix === "M") return Math.round(num * 1_000_000);
  if (suffix === "B") return Math.round(num * 1_000_000_000);
  return Math.round(num);
}

function buildChannelUrl(handle: string, channelUrl: string): string {
  const cleanUrl = channelUrl.trim();
  if (cleanUrl) {
    if (/^https?:\/\//i.test(cleanUrl)) return cleanUrl;
    return `https://${cleanUrl}`;
  }
  const cleanHandle = handle.trim().replace(/^@/, "");
  if (!cleanHandle) return "";
  return `https://www.youtube.com/@${encodeURIComponent(cleanHandle)}`;
}

export async function fetchLiveYouTubeData(): Promise<YouTubeSyncResult> {
  const db = readDb();
  const yt = db.settings.plugins.youtube;
  const handle = (yt.handle || "").trim();
  const channelUrl = buildChannelUrl(handle, yt.channelUrl || "");

  if (!channelUrl) {
    return {
      connected: false,
      handle,
      channelUrl: "",
    };
  }

  try {
    const res = await fetch(channelUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      return {
        connected: true,
        handle,
        channelUrl,
        error: `YouTube returned HTTP ${res.status}`,
      };
    }

    const html = await res.text();
    const initialDataMatch = html.match(
      /var ytInitialData = (\{[\s\S]*?\});<\/script>/
    );

    let title = handle.replace(/^@/, "") || "YouTube";
    let resolvedHandle = handle;
    let subscriberText: string | undefined;
    let videoCountText: string | undefined;

    if (initialDataMatch) {
      const data = JSON.parse(initialDataMatch[1]) as {
        metadata?: {
          channelMetadataRenderer?: {
            title?: string;
            vanityChannelUrl?: string;
          };
        };
        header?: {
          pageHeaderRenderer?: {
            content?: {
              pageHeaderViewModel?: {
                metadata?: {
                  contentMetadataViewModel?: {
                    metadataRows?: {
                      metadataParts?: {
                        text?: { content?: string };
                      }[];
                    }[];
                  };
                };
              };
            };
          };
          c4TabbedHeaderRenderer?: {
            subscriberCountText?: { simpleText?: string };
            videosCountText?: { runs?: { text?: string }[] };
          };
        };
      };

      const meta = data.metadata?.channelMetadataRenderer;
      if (meta?.title) title = meta.title;

      const rows =
        data.header?.pageHeaderRenderer?.content?.pageHeaderViewModel?.metadata
          ?.contentMetadataViewModel?.metadataRows || [];
      const parts = rows
        .flatMap((r) =>
          (r.metadataParts || []).map((p) => p?.text?.content || "")
        )
        .filter(Boolean);

      for (const part of parts) {
        if (part.startsWith("@")) {
          resolvedHandle = part;
        } else if (/subscriber/i.test(part)) {
          subscriberText = part;
        } else if (/video/i.test(part)) {
          videoCountText = part;
        }
      }

      if (!subscriberText) {
        subscriberText =
          data.header?.c4TabbedHeaderRenderer?.subscriberCountText?.simpleText;
      }
      if (!videoCountText) {
        const runs = data.header?.c4TabbedHeaderRenderer?.videosCountText?.runs;
        if (runs?.length) {
          videoCountText = runs.map((r) => r.text || "").join("").trim();
        }
      }
    }

    const subscriberCount = subscriberText
      ? parseCompactCount(subscriberText)
      : undefined;
    const videoCount = videoCountText
      ? parseCompactCount(videoCountText)
      : undefined;

    return {
      connected: true,
      handle: resolvedHandle || handle,
      channelUrl,
      profile: {
        title,
        handle: resolvedHandle || handle,
        channelUrl,
        subscriberCount,
        subscriberText,
        videoCount,
        videoCountText,
      },
    };
  } catch (err) {
    return {
      connected: true,
      handle,
      channelUrl,
      error: scrubSecretsFromText(
        err instanceof Error ? err.message : "Could not fetch YouTube stats",
        db.settings
      ),
    };
  }
}
