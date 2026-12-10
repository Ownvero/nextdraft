import { NextRequest, NextResponse } from "next/server";
import { readDb, getTodaySpendUsd } from "@/lib/store";
import { fetchLiveInstagramData, type InstagramSyncResult } from "@/lib/instagram";
import { fetchLiveTikTokData, type TikTokSyncResult } from "@/lib/tiktok";
import { fetchLiveYouTubeData, type YouTubeSyncResult } from "@/lib/youtube";
import { fetchLiveTwitterData, type TwitterSyncResult } from "@/lib/twitter";
import { getPostizSnapshot, metricValue, primaryChannel } from "@/lib/postiz";

export const runtime = "nodejs";

interface CachedSocials {
  at: number;
  instagram: InstagramSyncResult;
  tiktok: TikTokSyncResult;
  youtube: YouTubeSyncResult;
  twitter: TwitterSyncResult;
}

let socialCache: CachedSocials | null = null;
const CACHE_TTL_MS = 60_000;

export async function GET(req: NextRequest) {
  const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";
  const db = readDb();
  const now = Date.now();

  let instagram: InstagramSyncResult;
  let tiktok: TikTokSyncResult;
  let youtube: YouTubeSyncResult;
  let twitter: TwitterSyncResult;

  if (!forceRefresh && socialCache && now - socialCache.at < CACHE_TTL_MS) {
    instagram = socialCache.instagram;
    tiktok = socialCache.tiktok;
    youtube = socialCache.youtube;
    twitter = socialCache.twitter;
  } else {
    [instagram, tiktok, youtube, twitter] = await Promise.all([
      fetchLiveInstagramData(),
      fetchLiveTikTokData({ maxPages: 1 }),
      fetchLiveYouTubeData(),
      fetchLiveTwitterData(),
    ]);
    socialCache = { at: now, instagram, tiktok, youtube, twitter };
  }

  // Postiz runs on its own longer cache (strict API rate limit).
  const postiz = await getPostizSnapshot({ force: forceRefresh });
  const pzInstagram = primaryChannel(postiz, "instagram");
  const pzTiktok = primaryChannel(postiz, "tiktok");
  const pzYoutube = primaryChannel(postiz, "youtube");
  const channelSummary = (c: typeof pzInstagram) =>
    c
      ? {
          id: c.id,
          name: c.name,
          handle: c.handle,
          picture: c.picture,
          metrics: c.metrics,
          analyticsError: c.analyticsError,
          newFollowers: metricValue(c, "Follower Count", "Followers"),
          views: metricValue(c, "Views", "Video Views"),
          likes: metricValue(c, "Likes", "Recent Likes"),
          comments: metricValue(c, "Comments", "Recent Comments"),
          reach: metricValue(c, "Reach"),
        }
      : undefined;

  const completedVideoJobs = (db.videoJobs || []).filter(
    (j) => j.status === "completed" && Boolean(j.outputVideoPath)
  );
  const runningVideoJobs = (db.videoJobs || []).filter(
    (j) => j.status === "running"
  );
  const cardsWithCuts = db.cards.filter(
    (c) =>
      Boolean(c.renderedVideoPath) ||
      completedVideoJobs.some((j) => j.cardId === c.id)
  );
  const confirmedScripts = db.cards.filter((c) => Boolean(c.script?.trim()));
  const scheduledCards = db.cards.filter(
    (c) => c.stage === "scheduled" || Boolean(c.scheduledFor)
  );
  const unreadAlerts = (db.alerts || []).filter((a) => a.status === "unread");
  const draftLeads = (db.leads || []).filter((l) => l.status === "draft");

  const igFollowers = instagram.profile?.followersCount ?? 0;
  const ttFollowers = tiktok.profile?.followerCount ?? 0;
  const ytSubscribers = youtube.profile?.subscriberCount ?? 0;
  const twFollowers = twitter.profile?.followersCount ?? 0;
  const totalFollowers = igFollowers + ttFollowers + ytSubscribers + twFollowers;

  const igRecentLikes = instagram.media.reduce(
    (sum, m) => sum + (m.likeCount ?? 0),
    0
  );
  const igAvgLikes =
    instagram.media.length > 0
      ? Math.round(igRecentLikes / instagram.media.length)
      : 0;

  const ttRecentViews = tiktok.videos.reduce(
    (sum, v) => sum + (v.viewCount ?? 0),
    0
  );

  return NextResponse.json({
    fetchedAt: new Date().toISOString(),
    totals: {
      followers: totalFollowers,
      videosMade: Math.max(completedVideoJobs.length, cardsWithCuts.length),
      runningJobs: runningVideoJobs.length,
      activeProjects: db.cards.length,
      confirmedScripts: confirmedScripts.length,
      scheduledCount: scheduledCards.length,
      unreadAlerts: unreadAlerts.length,
      draftLeads: draftLeads.length,
      todaySpendUsd: getTodaySpendUsd(db.costLogs || []),
    },
    instagram: {
      ...instagram,
      handle: db.settings.plugins.instagram.handle,
      avgRecentLikes: igAvgLikes,
    },
    tiktok: {
      ...tiktok,
      handle: db.settings.plugins.tiktok.handle,
      recentViews: ttRecentViews,
    },
    youtube,
    twitter,
    postiz: {
      configured: postiz.configured,
      connected: postiz.connected,
      error: postiz.error,
      analyticsDays: postiz.analyticsDays,
      fetchedAt: postiz.fetchedAt,
      instagram: channelSummary(pzInstagram),
      tiktok: channelSummary(pzTiktok),
      youtube: channelSummary(pzYoutube),
      posts: postiz.posts,
    },
    gmail: {
      connected: Boolean(
        db.settings.proactive.gmailAddress &&
          db.settings.proactive.gmailAppPassword
      ),
      watching: Boolean(db.settings.proactive.enabled),
      address: db.settings.proactive.gmailAddress || "",
      lastCheckedAt: db.settings.proactive.lastCheckedAt,
    },
  });
}
