import { readDb } from "./store";
import { createSecretScrubber } from "./redact";

export interface InstagramProfile {
  id: string;
  username: string;
  name?: string;
  accountType?: string;
  followersCount?: number;
  followsCount?: number;
  mediaCount?: number;
  profilePictureUrl?: string;
}

export interface InstagramMediaItem {
  id: string;
  caption?: string;
  mediaType?: string;
  permalink?: string;
  thumbnailUrl?: string;
  mediaUrl?: string;
  timestamp?: string;
  likeCount?: number;
  commentsCount?: number;
}

export interface InstagramSyncResult {
  connected: boolean;
  profile?: InstagramProfile;
  media: InstagramMediaItem[];
  fetchedAt: string;
  error?: string;
}

export async function fetchLiveInstagramData(options?: {
  maxItems?: number;
}): Promise<InstagramSyncResult> {
  const db = readDb();
  const token = db.settings.plugins.instagram.accessToken?.trim();
  const savedAccountId = db.settings.plugins.instagram.accountId?.trim();
  const now = new Date().toISOString();
  const maxItems = options?.maxItems ?? 12;

  if (!token) {
    return {
      connected: false,
      media: [],
      fetchedAt: now,
      error: "No Instagram access token saved yet.",
    };
  }

  // Unified/Instagram Login tokens start with IG... -> graph.instagram.com
  // System-user / Facebook Login tokens start with EAA... -> graph.facebook.com
  const isIgLoginToken = token.startsWith("IG");
  const baseHost = isIgLoginToken
    ? "https://graph.instagram.com/v21.0"
    : "https://graph.facebook.com/v21.0";
  const scrub = createSecretScrubber(db.settings);

  try {
    let igUserId = savedAccountId || "me";
    let profileData: Record<string, unknown> = {};

    if (isIgLoginToken) {
      const profileUrl = `${baseHost}/me?fields=user_id,id,username,name,account_type,profile_picture_url,followers_count,follows_count,media_count&access_token=${encodeURIComponent(
        token
      )}`;
      const res = await fetch(profileUrl, { cache: "no-store" });
      const json = (await res.json()) as Record<string, unknown> & {
        error?: { message?: string };
      };
      if (!res.ok || json.error) {
        return {
          connected: false,
          media: [],
          fetchedAt: now,
          error: scrub(json.error?.message || `Instagram API HTTP ${res.status}`),
        };
      }
      profileData = json;
      igUserId = String(json.user_id || json.id || "me");
    } else if (savedAccountId) {
      // Direct System-User / Unified Login query using the Instagram Account ID
      const directUrl = `${baseHost}/${encodeURIComponent(
        savedAccountId
      )}?fields=id,username,name,followers_count,follows_count,media_count,profile_picture_url&access_token=${encodeURIComponent(
        token
      )}`;
      const res = await fetch(directUrl, { cache: "no-store" });
      const json = (await res.json()) as Record<string, unknown> & {
        error?: { message?: string };
      };
      if (!res.ok || json.error) {
        return {
          connected: false,
          media: [],
          fetchedAt: now,
          error: scrub(json.error?.message || `Instagram Graph API HTTP ${res.status}`),
        };
      }
      profileData = json;
      igUserId = String(json.id || savedAccountId);
    } else {
      // Facebook Graph token without explicit Account ID: try /me/accounts
      const acctUrl = `${baseHost}/me/accounts?fields=instagram_business_account{id,username,name,followers_count,follows_count,media_count,profile_picture_url}&access_token=${encodeURIComponent(
        token
      )}`;
      const res = await fetch(acctUrl, { cache: "no-store" });
      const json = (await res.json()) as {
        data?: { instagram_business_account?: Record<string, unknown> }[];
        error?: { message?: string };
      };
      const igBiz = json.data?.find((p) => p.instagram_business_account)
        ?.instagram_business_account;

      if (igBiz) {
        profileData = igBiz;
        igUserId = String(igBiz.id);
      } else {
        return {
          connected: false,
          media: [],
          fetchedAt: now,
          error:
            "Paste the Instagram Account ID shown right under your username on Meta's 'Generate access tokens' table (e.g. 17841400000000000) into the Instagram Account ID box and click Save & Sync.",
        };
      }
    }

    const profile: InstagramProfile = {
      id: String(profileData.user_id || profileData.id || igUserId),
      username: String(
        profileData.username || db.settings.plugins.instagram.handle || "instagram"
      ),
      name: profileData.name ? String(profileData.name) : undefined,
      accountType: profileData.account_type
        ? String(profileData.account_type)
        : undefined,
      followersCount:
        typeof profileData.followers_count === "number"
          ? profileData.followers_count
          : undefined,
      followsCount:
        typeof profileData.follows_count === "number"
          ? profileData.follows_count
          : undefined,
      mediaCount:
        typeof profileData.media_count === "number"
          ? profileData.media_count
          : undefined,
      profilePictureUrl: profileData.profile_picture_url
        ? String(profileData.profile_picture_url)
        : undefined,
    };

    // Fetch Reels & Posts (paginate via paging.next up to maxItems)
    const mediaHost =
      isIgLoginToken || igUserId === "me"
        ? "https://graph.instagram.com/v21.0"
        : baseHost;
    const pageSize = Math.min(50, Math.max(8, maxItems));
    let nextUrl: string | undefined = `${mediaHost}/${encodeURIComponent(
      isIgLoginToken ? "me" : igUserId
    )}/media?fields=id,caption,media_type,permalink,thumbnail_url,media_url,timestamp,like_count,comments_count&limit=${pageSize}&access_token=${encodeURIComponent(
      token
    )}`;

    const media: InstagramMediaItem[] = [];
    try {
      let pagesFetched = 0;
      const maxPages = Math.ceil(maxItems / pageSize) + 1;
      while (nextUrl && media.length < maxItems && pagesFetched < maxPages) {
        const mRes = await fetch(nextUrl, { cache: "no-store" });
        const mJson = (await mRes.json()) as {
          data?: Record<string, unknown>[];
          paging?: { next?: string };
        };
        if (!mRes.ok || !Array.isArray(mJson.data) || mJson.data.length === 0) {
          break;
        }
        for (const m of mJson.data) {
          if (media.length >= maxItems) break;
          media.push({
            id: String(m.id || ""),
            caption: m.caption ? String(m.caption) : undefined,
            mediaType: m.media_type ? String(m.media_type) : undefined,
            permalink: m.permalink ? String(m.permalink) : undefined,
            thumbnailUrl: m.thumbnail_url ? String(m.thumbnail_url) : undefined,
            mediaUrl: m.media_url ? String(m.media_url) : undefined,
            timestamp: m.timestamp ? String(m.timestamp) : undefined,
            likeCount: typeof m.like_count === "number" ? m.like_count : undefined,
            commentsCount:
              typeof m.comments_count === "number" ? m.comments_count : undefined,
          });
        }
        nextUrl = mJson.paging?.next;
        pagesFetched += 1;
      }
    } catch {
      // Profile succeeded even if media permissions weren't granted yet
    }

    return {
      connected: true,
      profile,
      media,
      fetchedAt: now,
    };
  } catch (err) {
    return {
      connected: false,
      media: [],
      fetchedAt: now,
      error: scrub(err instanceof Error ? err.message : "Instagram sync failed"),
    };
  }
}
