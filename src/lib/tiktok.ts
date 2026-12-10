import crypto from "node:crypto";
import { scrubSecretsFromText } from "./redact";
import { readDb, updateDb, writeDb } from "./store";
import type { SettingsConfig } from "./types";

type TikTokSettings = SettingsConfig["plugins"]["tiktok"];

export const TIKTOK_REDIRECT_URI =
  "http://localhost:3000/api/plugins/tiktok/callback";

export interface TikTokProfile {
  openId: string;
  displayName: string;
  bioDescription?: string;
  avatarUrl?: string;
  profileDeepLink?: string;
  followerCount?: number;
  followingCount?: number;
  likesCount?: number;
  videoCount?: number;
}

export interface TikTokVideoItem {
  id: string;
  title?: string;
  description?: string;
  duration?: number;
  coverImageUrl?: string;
  shareUrl?: string;
  viewCount?: number;
  likeCount?: number;
  commentCount?: number;
  shareCount?: number;
  createTime?: number;
}

export interface TikTokSyncResult {
  connected: boolean;
  profile?: TikTokProfile;
  videos: TikTokVideoItem[];
  fetchedAt: string;
  error?: string;
}

export function buildTikTokAuthUrl(): string {
  const db = readDb();
  const clientKey = db.settings.plugins.tiktok.clientKey?.trim();
  if (!clientKey) {
    throw new Error(
      "Paste your TikTok Sandbox Client Key and Client Secret first, then click Save & Connect TikTok."
    );
  }

  // TikTok Desktop Login Kit v2 requires PKCE with lowercase HEX SHA-256 code_challenge
  const codeVerifier = crypto.randomBytes(32).toString("base64url").slice(0, 64);
  const codeChallenge = crypto
    .createHash("sha256")
    .update(codeVerifier)
    .digest("hex");
  const state = crypto.randomBytes(16).toString("hex");

  db.settings.plugins.tiktok.codeVerifier = codeVerifier;
  db.settings.plugins.tiktok.oauthState = state;
  writeDb(db);

  const scopes = [
    "user.info.basic",
    "user.info.stats",
    "video.list",
    "video.upload",
  ].join(",");

  const params = new URLSearchParams({
    client_key: clientKey,
    scope: scopes,
    response_type: "code",
    redirect_uri: TIKTOK_REDIRECT_URI,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });

  return `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`;
}

export async function exchangeTikTokCode(
  code: string,
  state?: string | null
): Promise<{ ok: boolean; error?: string }> {
  const db = readDb();
  const tt = db.settings.plugins.tiktok;

  if (!tt.clientKey || !tt.clientSecret) {
    return { ok: false, error: "TikTok Client Key or Client Secret is missing." };
  }

  // The state must match the one this studio issued, and is single-use.
  const expectedState = Buffer.from(tt.oauthState || "");
  const givenState = Buffer.from(state || "");
  if (!givenState.length || givenState.length !== expectedState.length ||
      !crypto.timingSafeEqual(givenState, expectedState)) {
    return { ok: false, error: "OAuth state mismatch. Please try connecting again from Plugins." };
  }
  tt.oauthState = undefined;
  writeDb(db);

  const body = new URLSearchParams({
    client_key: tt.clientKey.trim(),
    client_secret: tt.clientSecret.trim(),
    code,
    grant_type: "authorization_code",
    redirect_uri: TIKTOK_REDIRECT_URI,
  });

  if (tt.codeVerifier) {
    body.set("code_verifier", tt.codeVerifier);
  }

  const res = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Cache-Control": "no-cache",
    },
    body: body.toString(),
  });

  const json = (await res.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    open_id?: string;
    error?: string;
    error_description?: string;
  };

  if (!res.ok || !json.access_token) {
    return {
      ok: false,
      error: scrubSecretsFromText(
        json.error_description ||
        json.error ||
        `TikTok token exchange failed (HTTP ${res.status})`,
        db.settings,
        [code, state, tt.codeVerifier],
      ),
    };
  }

  const token = json.access_token;
  const saved = updateDb((current) => {
    const settings = current.settings.plugins.tiktok;
    if (settings.clientKey !== tt.clientKey || settings.clientSecret !== tt.clientSecret ||
        settings.codeVerifier !== tt.codeVerifier || settings.oauthState !== undefined) {
      return;
    }
    settings.accessToken = token;
    if (json.refresh_token) settings.refreshToken = json.refresh_token;
    if (json.open_id) settings.openId = json.open_id;
    settings.expiresAt = Date.now() + (Number(json.expires_in) || 86400) * 1000;
    settings.connected = true;
    settings.codeVerifier = undefined;
    return true;
  });

  return saved ? { ok: true } : { ok: false, error: "TikTok connection changed. Please connect again from Plugins." };
}

const refreshRequests = new Map<string, Promise<string | null>>();

async function refreshTikTokAccessToken(tt: TikTokSettings) {
  try {
    const body = new URLSearchParams({
      client_key: tt.clientKey.trim(),
      client_secret: tt.clientSecret.trim(),
      grant_type: "refresh_token",
      refresh_token: tt.refreshToken,
    });
    const res = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Cache-Control": "no-cache",
      },
      body: body.toString(),
      signal: AbortSignal.timeout(25_000),
    });
    const json = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    const token = json.access_token;
    if (res.ok && token) {
      const applied = updateDb((current) => {
        const settings = current.settings.plugins.tiktok;
        if (settings.clientKey !== tt.clientKey || settings.clientSecret !== tt.clientSecret ||
            settings.accessToken !== tt.accessToken || settings.refreshToken !== tt.refreshToken) {
          return;
        }
        settings.accessToken = token;
        if (json.refresh_token) settings.refreshToken = json.refresh_token;
        settings.expiresAt = Date.now() + (Number(json.expires_in) || 86400) * 1000;
        return true;
      });
      if (applied) return token;
    }
  } catch {
    // Try the most recent saved token if the provider refresh fails.
  }
  return readDb().settings.plugins.tiktok.accessToken || null;
}

export async function getValidTikTokAccessToken(): Promise<string | null> {
  const db = readDb();
  const tt = db.settings.plugins.tiktok;
  if (!tt.accessToken) return null;

  // Auto-refresh if expiring within 5 minutes
  const needsRefresh =
    Boolean(tt.refreshToken) &&
    Boolean(tt.expiresAt) &&
    Date.now() > (tt.expiresAt || 0) - 5 * 60 * 1000;

  if (needsRefresh && tt.clientKey && tt.clientSecret && tt.refreshToken) {
    const refreshKey = tt.refreshToken;
    const pending = refreshRequests.get(refreshKey);
    if (pending) return pending;
    const request = refreshTikTokAccessToken(tt).finally(() => refreshRequests.delete(refreshKey));
    refreshRequests.set(refreshKey, request);
    return request;
  }

  return tt.accessToken;
}

export async function fetchLiveTikTokData(options?: {
  maxPages?: number;
}): Promise<TikTokSyncResult> {
  const now = new Date().toISOString();
  const token = await getValidTikTokAccessToken();

  if (!token) {
    return {
      connected: false,
      videos: [],
      fetchedAt: now,
      error:
        "Not connected yet. Paste your Sandbox Client Key & Client Secret and click Connect TikTok.",
    };
  }

  try {
    // Only request fields covered by user.info.basic + user.info.stats
    const userFields = [
      "open_id",
      "avatar_url",
      "display_name",
      "follower_count",
      "following_count",
      "likes_count",
      "video_count",
    ].join(",");

    const userRes = await fetch(
      `https://open.tiktokapis.com/v2/user/info/?fields=${encodeURIComponent(
        userFields
      )}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      }
    );

    const userJson = (await userRes.json()) as {
      data?: { user?: Record<string, unknown> };
      error?: { code?: string; message?: string };
    };

    if (
      !userRes.ok ||
      (userJson.error?.code && userJson.error.code !== "ok")
    ) {
      return {
        connected: false,
        videos: [],
        fetchedAt: now,
        error: scrubSecretsFromText(
          userJson.error?.message || `TikTok API HTTP ${userRes.status}`,
          readDb().settings,
          [token],
        ),
      };
    }

    const u = userJson.data?.user || {};
    const profile: TikTokProfile = {
      openId: String(u.open_id || ""),
      displayName: String(u.display_name || "TikTok Creator"),
      avatarUrl: u.avatar_url ? String(u.avatar_url) : undefined,
      followerCount:
        typeof u.follower_count === "number" ? u.follower_count : undefined,
      followingCount:
        typeof u.following_count === "number" ? u.following_count : undefined,
      likesCount: typeof u.likes_count === "number" ? u.likes_count : undefined,
      videoCount: typeof u.video_count === "number" ? u.video_count : undefined,
    };

    // Save handle if blank
    updateDb((current) => {
      const settings = current.settings.plugins.tiktok;
      if (settings.accessToken !== token || settings.handle || !profile.displayName) return;
      settings.handle = profile.displayName;
      settings.connected = true;
      return true;
    });

    // Fetch videos (paginate if maxPages > 1 so Director can see oldest/first posts too)
    const videos: TikTokVideoItem[] = [];
    const maxPages = options?.maxPages ?? 1;
    try {
      const videoFields = [
        "id",
        "title",
        "video_description",
        "duration",
        "cover_image_url",
        "share_url",
        "view_count",
        "like_count",
        "comment_count",
        "share_count",
        "create_time",
      ].join(",");

      let cursor: number | undefined;
      for (let page = 0; page < maxPages; page++) {
        const payload: Record<string, unknown> = { max_count: 20 };
        if (cursor !== undefined) payload.cursor = cursor;

        const vidRes = await fetch(
          `https://open.tiktokapis.com/v2/video/list/?fields=${encodeURIComponent(
            videoFields
          )}`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(payload),
            cache: "no-store",
          }
        );

        const vidJson = (await vidRes.json()) as {
          data?: {
            videos?: Record<string, unknown>[];
            cursor?: number;
            has_more?: boolean;
          };
        };

        if (!vidRes.ok || !Array.isArray(vidJson.data?.videos)) break;

        for (const v of vidJson.data.videos) {
          videos.push({
            id: String(v.id || ""),
            title: v.title ? String(v.title) : undefined,
            description: v.video_description
              ? String(v.video_description)
              : undefined,
            duration: typeof v.duration === "number" ? v.duration : undefined,
            coverImageUrl: v.cover_image_url
              ? String(v.cover_image_url)
              : undefined,
            shareUrl: v.share_url ? String(v.share_url) : undefined,
            viewCount:
              typeof v.view_count === "number" ? v.view_count : undefined,
            likeCount:
              typeof v.like_count === "number" ? v.like_count : undefined,
            commentCount:
              typeof v.comment_count === "number" ? v.comment_count : undefined,
            shareCount:
              typeof v.share_count === "number" ? v.share_count : undefined,
            createTime:
              typeof v.create_time === "number" ? v.create_time : undefined,
          });
        }

        if (!vidJson.data?.has_more || !vidJson.data?.cursor) break;
        cursor = vidJson.data.cursor;
      }
    } catch {
      // Profile succeeded even if video.list wasn't granted
    }

    return {
      connected: true,
      profile,
      videos,
      fetchedAt: now,
    };
  } catch (err) {
    return {
      connected: false,
      videos: [],
      fetchedAt: now,
      error: scrubSecretsFromText(
        err instanceof Error ? err.message : "TikTok sync failed",
        readDb().settings,
        [token],
      ),
    };
  }
}
