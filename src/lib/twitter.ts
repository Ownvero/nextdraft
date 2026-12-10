import { readDb } from "./store";
import { createSecretScrubber } from "./redact";

export interface TwitterProfile {
  id: string;
  username: string;
  name?: string;
  followersCount?: number;
  followingCount?: number;
  tweetCount?: number;
}

export interface TwitterPost {
  id: string;
  text: string;
  createdAt?: string;
  likeCount?: number;
  replyCount?: number;
  retweetCount?: number;
  permalink: string;
}

export interface TwitterSyncResult {
  connected: boolean;
  handle: string;
  profile?: TwitterProfile;
  tweets: TwitterPost[];
  error?: string;
}

export async function fetchLiveTwitterData(): Promise<TwitterSyncResult> {
  const db = readDb();
  const tw = db.settings.plugins.twitter;
  const handle = (tw?.handle || "").trim().replace(/^@/, "");
  const bearerToken = (tw?.bearerToken || "").trim();

  if (!handle) {
    return { connected: false, handle: "", tweets: [] };
  }

  if (!bearerToken) {
    return {
      connected: true,
      handle,
      tweets: [],
    };
  }

  const scrub = createSecretScrubber(db.settings);
  try {
    const userRes = await fetch(
      `https://api.x.com/2/users/by/username/${encodeURIComponent(
        handle
      )}?user.fields=public_metrics,name,username`,
      {
        headers: { Authorization: `Bearer ${bearerToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      }
    );

    const userJson = (await userRes.json()) as {
      data?: {
        id: string;
        name?: string;
        username: string;
        public_metrics?: {
          followers_count?: number;
          following_count?: number;
          tweet_count?: number;
        };
      };
      detail?: string;
      title?: string;
    };

    if (!userRes.ok || !userJson.data) {
      return {
        connected: true,
        handle,
        tweets: [],
        error: scrub(userJson.detail || userJson.title || `X API HTTP ${userRes.status}`),
      };
    }

    const u = userJson.data;
    const profile: TwitterProfile = {
      id: u.id,
      username: u.username,
      name: u.name,
      followersCount: u.public_metrics?.followers_count,
      followingCount: u.public_metrics?.following_count,
      tweetCount: u.public_metrics?.tweet_count,
    };

    let tweets: TwitterPost[] = [];
    try {
      const twRes = await fetch(
        `https://api.x.com/2/users/${encodeURIComponent(
          u.id
        )}/tweets?max_results=10&exclude=retweets&tweet.fields=created_at,public_metrics`,
        {
          headers: { Authorization: `Bearer ${bearerToken}` },
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        }
      );
      if (twRes.ok) {
        const twJson = (await twRes.json()) as {
          data?: {
            id: string;
            text: string;
            created_at?: string;
            public_metrics?: {
              like_count?: number;
              reply_count?: number;
              retweet_count?: number;
            };
          }[];
        };
        tweets = (twJson.data || []).map((t) => ({
          id: t.id,
          text: t.text,
          createdAt: t.created_at,
          likeCount: t.public_metrics?.like_count,
          replyCount: t.public_metrics?.reply_count,
          retweetCount: t.public_metrics?.retweet_count,
          permalink: `https://x.com/${u.username}/status/${t.id}`,
        }));
      }
    } catch {
      // Non-fatal if X Free tier doesn't allow timeline reads
    }

    return {
      connected: true,
      handle: u.username,
      profile,
      tweets,
    };
  } catch (err) {
    return {
      connected: true,
      handle,
      tweets: [],
      error: scrub(err instanceof Error ? err.message : "Could not reach X API"),
    };
  }
}
