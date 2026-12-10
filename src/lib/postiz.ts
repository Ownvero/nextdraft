import { readDb } from "./store";

// Postiz public API (https://docs.postiz.com/public-api).
// What it can and cannot give us, verified against a live account:
// - Channel analytics: aggregate metrics per channel (views, likes, reach...).
//   Instagram "Follower Count" is NEW followers per day, not the total;
//   TikTok exposes no follower metric at all.
// - Posts: only posts created through Postiz, not the account's full history.
// The public API is rate limited (documented as low as 30 requests/hour), so
// results are cached and refreshes are throttled.

export type PostizPlatform = "instagram" | "tiktok" | "youtube" | "x" | "other";

export interface PostizMetric {
  label: string;
  total: number;
  aggregation?: string;
}

export interface PostizChannel {
  id: string;
  platform: PostizPlatform;
  identifier: string;
  name: string;
  handle?: string;
  picture?: string;
  disabled: boolean;
  metrics: PostizMetric[];
  analyticsError?: string;
}

export interface PostizPost {
  id: string;
  platform: PostizPlatform;
  channelName: string;
  content: string;
  publishDate?: string;
  state?: string;
  url?: string;
  metrics: PostizMetric[];
}

export interface PostizSnapshot {
  configured: boolean;
  connected: boolean;
  error?: string;
  analyticsDays: number;
  channels: PostizChannel[];
  posts: PostizPost[];
  fetchedAt: string;
}

const ANALYTICS_DAYS = 30;
const CACHE_TTL_MS = 20 * 60_000;
const MIN_FORCE_INTERVAL_MS = 5 * 60_000;
const MAX_POST_ANALYTICS = 5;

const g = globalThis as unknown as {
  __nextdraftPostizCache?: { key: string; at: number; snapshot: PostizSnapshot };
  __nextdraftPostizInflight?: Promise<PostizSnapshot>;
};

function platformOf(identifier: string | undefined): PostizPlatform {
  const id = (identifier || "").toLowerCase();
  if (id.startsWith("instagram")) return "instagram";
  if (id.startsWith("tiktok")) return "tiktok";
  if (id.startsWith("youtube")) return "youtube";
  if (id === "x" || id.startsWith("twitter")) return "x";
  return "other";
}

function toMetrics(raw: unknown): PostizMetric[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((m): m is Record<string, unknown> => Boolean(m) && typeof m === "object")
    .map((m) => ({
      label: String(m.label ?? ""),
      total: Number(m.total ?? 0) || 0,
      aggregation: typeof m.aggregation === "string" ? m.aggregation : undefined,
    }))
    .filter((m) => m.label);
}

export function postizApiBase(apiUrl: string): string {
  const trimmed = apiUrl.trim().replace(/\/+$/, "");
  // Cloud: https://api.postiz.com/public/v1. Self-hosted: https://host/api/public/v1.
  return /\/public\/v1$/.test(trimmed) ? trimmed : `${trimmed}/public/v1`;
}

async function postizGet(base: string, key: string, path: string): Promise<unknown> {
  const res = await fetch(`${base}${path}`, {
    headers: { Authorization: key },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    const hint =
      res.status === 401 || res.status === 403
        ? " (check your Postiz API key)"
        : res.status === 429
        ? " (Postiz rate limit reached, try again later)"
        : "";
    throw new Error(`Postiz HTTP ${res.status}${hint}${body ? `: ${body.slice(0, 160)}` : ""}`);
  }
  return res.json();
}

async function loadSnapshot(apiUrl: string, apiKey: string): Promise<PostizSnapshot> {
  const base = postizApiBase(apiUrl);
  const fetchedAt = new Date().toISOString();

  const rawIntegrations = await postizGet(base, apiKey, "/integrations");
  const integrations = Array.isArray(rawIntegrations)
    ? (rawIntegrations as Record<string, unknown>[])
    : [];

  const channels: PostizChannel[] = integrations.map((i) => ({
    id: String(i.id),
    platform: platformOf(String(i.identifier ?? i.providerIdentifier ?? "")),
    identifier: String(i.identifier ?? i.providerIdentifier ?? ""),
    name: String(i.name ?? ""),
    handle: i.profile ? String(i.profile).replace(/^@/, "") : undefined,
    picture: i.picture ? String(i.picture) : undefined,
    disabled: Boolean(i.disabled),
    metrics: [],
  }));

  // Analytics only for the platforms the studio displays.
  await Promise.all(
    channels
      .filter((c) => !c.disabled && c.platform !== "other")
      .map(async (c) => {
        try {
          c.metrics = toMetrics(
            await postizGet(base, apiKey, `/analytics/${encodeURIComponent(c.id)}?date=${ANALYTICS_DAYS}`)
          );
        } catch (err) {
          c.analyticsError = err instanceof Error ? err.message : String(err);
        }
      })
  );

  const byId = new Map(channels.map((c) => [c.id, c]));
  const start = new Date(Date.now() - 90 * 86_400_000).toISOString();
  const end = new Date(Date.now() + 30 * 86_400_000).toISOString();
  let posts: PostizPost[] = [];
  try {
    const raw = (await postizGet(
      base,
      apiKey,
      `/posts?startDate=${encodeURIComponent(start)}&endDate=${encodeURIComponent(end)}`
    )) as { posts?: Record<string, unknown>[] };
    posts = (raw.posts ?? []).map((p) => {
      const integration = (p.integration ?? {}) as Record<string, unknown>;
      const channel = byId.get(String(integration.id ?? ""));
      return {
        id: String(p.id),
        platform: channel?.platform ?? platformOf(String(integration.providerIdentifier ?? "")),
        channelName: channel?.name ?? String(integration.name ?? ""),
        content: String(p.content ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
        publishDate: p.publishDate ? String(p.publishDate) : undefined,
        state: p.state ? String(p.state) : undefined,
        url: p.releaseURL ? String(p.releaseURL) : undefined,
        metrics: [],
      };
    });
  } catch {
    // Channel analytics are still useful without the post list.
  }

  // Per-post stats for the newest published posts only (rate limit).
  const published = posts
    .filter((p) => p.state === "PUBLISHED")
    .sort((a, b) => (b.publishDate || "").localeCompare(a.publishDate || ""))
    .slice(0, MAX_POST_ANALYTICS);
  await Promise.all(
    published.map(async (p) => {
      try {
        p.metrics = toMetrics(
          await postizGet(base, apiKey, `/analytics/post/${encodeURIComponent(p.id)}?date=${ANALYTICS_DAYS}`)
        );
      } catch {
        // Missing release id or unsupported platform: keep the post without stats.
      }
    })
  );

  return {
    configured: true,
    connected: true,
    analyticsDays: ANALYTICS_DAYS,
    channels,
    posts,
    fetchedAt,
  };
}

export async function getPostizSnapshot(options?: { force?: boolean }): Promise<PostizSnapshot> {
  const db = readDb();
  const apiUrl = db.settings.postizApiUrl?.trim();
  const apiKey = db.settings.postizApiKey?.trim();
  const now = Date.now();
  if (!apiUrl || !apiKey) {
    return {
      configured: false,
      connected: false,
      analyticsDays: ANALYTICS_DAYS,
      channels: [],
      posts: [],
      fetchedAt: new Date(now).toISOString(),
    };
  }

  // Cache is keyed on the credentials so editing them in Plugins takes effect.
  const key = `${apiUrl}|${apiKey.slice(-8)}`;
  const cached = g.__nextdraftPostizCache;
  if (cached && cached.key === key) {
    const age = now - cached.at;
    const fresh = age < (options?.force ? MIN_FORCE_INTERVAL_MS : CACHE_TTL_MS);
    if (fresh) return cached.snapshot;
  }
  if (g.__nextdraftPostizInflight) return g.__nextdraftPostizInflight;

  g.__nextdraftPostizInflight = loadSnapshot(apiUrl, apiKey)
    .catch((err): PostizSnapshot => {
      // Keep serving the last good data if a refresh fails (e.g. rate limit).
      if (cached && cached.key === key) {
        return { ...cached.snapshot, error: err instanceof Error ? err.message : String(err) };
      }
      return {
        configured: true,
        connected: false,
        error: err instanceof Error ? err.message : "Could not reach Postiz",
        analyticsDays: ANALYTICS_DAYS,
        channels: [],
        posts: [],
        fetchedAt: new Date().toISOString(),
      };
    })
    .then((snapshot) => {
      if (snapshot.connected && !snapshot.error) {
        g.__nextdraftPostizCache = { key, at: Date.now(), snapshot };
      }
      return snapshot;
    })
    .finally(() => {
      g.__nextdraftPostizInflight = undefined;
    });
  return g.__nextdraftPostizInflight;
}

export function invalidatePostizCache(): void {
  g.__nextdraftPostizCache = undefined;
}

export function metricValue(channel: PostizChannel | undefined, ...labels: string[]): number | undefined {
  if (!channel) return undefined;
  for (const label of labels) {
    const m = channel.metrics.find((x) => x.label.toLowerCase() === label.toLowerCase());
    if (m) return m.total;
  }
  return undefined;
}

export function primaryChannel(snapshot: PostizSnapshot, platform: PostizPlatform): PostizChannel | undefined {
  return snapshot.channels.find((c) => c.platform === platform && !c.disabled);
}

export function describePostizForAgents(snapshot: PostizSnapshot): string {
  if (!snapshot.connected || snapshot.channels.length === 0) return "";
  const fmtMetrics = (ms: PostizMetric[]) =>
    ms.map((m) => `${m.label}: ${Number.isInteger(m.total) ? m.total.toLocaleString() : m.total.toFixed(1)}`).join(" | ");
  const lines: string[] = [];
  for (const c of snapshot.channels.filter((x) => !x.disabled)) {
    lines.push(
      `### ${c.platform.toUpperCase()} via Postiz: ${c.name}${c.handle ? ` (@${c.handle})` : ""}\n` +
        (c.metrics.length
          ? `Last ${snapshot.analyticsDays} days: ${fmtMetrics(c.metrics)}`
          : c.analyticsError
          ? `Analytics unavailable: ${c.analyticsError}`
          : "No analytics returned for this channel.")
    );
  }
  const posts = [...snapshot.posts]
    .sort((a, b) => (b.publishDate || "").localeCompare(a.publishDate || ""))
    .slice(0, 15);
  if (posts.length) {
    lines.push(
      "### Posts created through Postiz (newest first)\n" +
        posts
          .map(
            (p) =>
              `- [${(p.publishDate || "").slice(0, 10) || "unscheduled"}] ${p.platform} (${p.state || "?"}) "${p.content.slice(0, 140)}"` +
              (p.metrics.length ? ` | ${fmtMetrics(p.metrics)}` : "") +
              (p.url ? ` | url: ${p.url}` : "")
          )
          .join("\n")
    );
  }
  return (
    "## POSTIZ-CONNECTED CHANNELS (VERIFIED REAL DATA)\n" +
    "Note: Postiz reports aggregate channel analytics only. Instagram 'Follower Count' is new followers gained in the period, not the total. " +
    "TikTok total followers are not available via Postiz. Only posts created through Postiz are listed; say so if asked about older posts.\n\n" +
    lines.join("\n\n")
  );
}
