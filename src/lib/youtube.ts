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

export interface YouTubeVideoItem {
  id: string;
  title: string;
  url: string;
  publishedAt?: string;
  description?: string;
  viewCount?: number;
  likeCount?: number;
}

export interface YouTubeSyncResult {
  connected: boolean;
  handle: string;
  channelUrl: string;
  profile?: YouTubeProfile;
  /** Latest uploads, only when requested with { includeVideos: true }. */
  videos?: YouTubeVideoItem[];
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

/** "530 million subscribers" -> "530M subscribers" */
function shortenCount(text: string): string {
  return text.replace(/(\d)\s*(thousand|million|billion)\b/i, (_, digit: string, unit: string) =>
    digit + { thousand: "K", million: "M", billion: "B" }[unit.toLowerCase()]
  );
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

const REQUEST_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9",
  // Declines optional cookies, so UK/EU visitors get the channel page instead
  // of YouTube's cookie-consent page (which has no channel data).
  Cookie: "SOCS=CAI",
};

function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Parse YouTube's public channel feed (newest uploads first). */
export function parseYouTubeFeed(xml: string): YouTubeVideoItem[] {
  return Array.from(xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g), ([, entry]) => {
    const text = (re: RegExp) => {
      const value = entry.match(re)?.[1];
      return value === undefined ? undefined : decodeXml(value).trim();
    };
    const count = (re: RegExp) => {
      const value = entry.match(re)?.[1];
      return value === undefined ? undefined : Number(value);
    };
    const id = text(/<yt:videoId>([^<]+)</) ?? "";
    return {
      id,
      title: text(/<title>([^<]*)</) ?? "",
      url: text(/<link rel="alternate" href="([^"]+)"/) ?? `https://www.youtube.com/watch?v=${id}`,
      publishedAt: text(/<published>([^<]+)</),
      description: text(/<media:description>([^<]*)</),
      viewCount: count(/<media:statistics views="(\d+)"/),
      likeCount: count(/<media:starRating count="(\d+)"/),
    };
  })
    .filter((video) => video.id)
    .sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
}

async function fetchLatestVideos(channelId: string): Promise<YouTubeVideoItem[]> {
  const res = await fetch(
    `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`,
    { headers: REQUEST_HEADERS, cache: "no-store", signal: AbortSignal.timeout(8000) }
  );
  if (!res.ok) throw new Error(`YouTube's video feed returned HTTP ${res.status}`);
  return parseYouTubeFeed(await res.text());
}

export async function fetchLiveYouTubeData(
  options: { includeVideos?: boolean } = {}
): Promise<YouTubeSyncResult> {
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
      headers: REQUEST_HEADERS,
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
    let channelId: string | undefined;

    if (initialDataMatch) {
      const data = JSON.parse(initialDataMatch[1]) as {
        metadata?: {
          channelMetadataRenderer?: {
            title?: string;
            externalId?: string;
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
                        accessibilityLabel?: string;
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
      channelId = meta?.externalId;

      const rows =
        data.header?.pageHeaderRenderer?.content?.pageHeaderViewModel?.metadata
          ?.contentMetadataViewModel?.metadataRows || [];
      const parts = rows
        .flatMap((r) =>
          (r.metadataParts || []).flatMap((p) => {
            // YouTube alternates between two headers. One spells the counts out
            // ("661 subscribers"); the other shows bare numbers beside icons
            // ("66110") and spells them out only in the accessibility label.
            const label = p?.accessibilityLabel || "";
            return /subscriber|video/i.test(label)
              ? label.split(", ").map(shortenCount)
              : [p?.text?.content || ""];
          })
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

    let videos: YouTubeVideoItem[] | undefined;
    let error: string | undefined;
    if (options.includeVideos) {
      try {
        if (!channelId) throw new Error("YouTube didn't return this channel's details");
        videos = await fetchLatestVideos(channelId);
      } catch (err) {
        // Keep the channel stats even when the uploads can't be read.
        error = err instanceof Error ? err.message : "Could not read recent uploads";
      }
    }

    return {
      connected: true,
      handle: resolvedHandle || handle,
      channelUrl,
      ...(videos ? { videos } : {}),
      ...(error ? { error } : {}),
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
