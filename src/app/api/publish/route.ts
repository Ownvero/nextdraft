import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { readDb, writeDb } from "@/lib/store";
import { registerTempVideo, revokeTempVideo } from "@/lib/temp-media";
import { getValidTikTokAccessToken } from "@/lib/tiktok";
import type { Platform } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EXTENDED_PATH = [
  process.env.HOME ? `${process.env.HOME}/.local/bin` : "",
  "/opt/homebrew/bin",
  "/usr/local/bin",
  process.env.PATH || "",
]
  .filter(Boolean)
  .join(":");

function findCloudflaredBin(): string | null {
  for (const candidate of [
    "/opt/homebrew/bin/cloudflared",
    "/usr/local/bin/cloudflared",
  ]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

async function startQuickTunnel(
  localPort = 3000
): Promise<{ url: string; stop: () => void }> {
  const bin = findCloudflaredBin() || "cloudflared";
  return new Promise((resolve, reject) => {
    let settled = false;
    let child: ChildProcess;
    try {
      child = spawn(
        bin,
        ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${localPort}`],
        {
          env: { ...process.env, PATH: EXTENDED_PATH },
          stdio: ["ignore", "pipe", "pipe"],
        }
      );
    } catch {
      reject(
        new Error(
          'cloudflared is not installed. Run "brew install cloudflared" in Terminal once to publish local MP4s straight to Instagram.'
        )
      );
      return;
    }

    const stop = () => {
      try {
        child.kill("SIGTERM");
      } catch {}
    };

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        stop();
        reject(new Error("Timed out starting temporary Cloudflare tunnel."));
      }
    }, 20_000);

    const onChunk = (buf: Buffer) => {
      if (settled) return;
      const text = buf.toString("utf-8");
      const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (match) {
        settled = true;
        clearTimeout(timer);
        resolve({ url: match[0], stop });
      }
    };

    child.stdout?.on("data", onChunk);
    child.stderr?.on("data", onChunk);
    child.on("error", () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(
          new Error(
            'cloudflared is not installed. Run "brew install cloudflared" in Terminal once to publish local MP4s straight to Instagram.'
          )
        );
      }
    });
    child.on("exit", (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(
          new Error(
            `Temporary Cloudflare tunnel exited early (code ${code ?? "?"}).`
          )
        );
      }
    });
  });
}

async function publishLocalVideoToInstagramReel(
  videoPath: string,
  caption: string,
  port = 3000
): Promise<{ mediaId: string }> {
  const token = registerTempVideo(videoPath);
  const tunnel = await startQuickTunnel(port);
  const publicUrl = `${tunnel.url}/api/media/ig-temp/${token}`;

  try {
    // Wait briefly for Cloudflare quick-tunnel DNS to become reachable before Meta fetches it
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      try {
        const probe = await fetch(publicUrl, {
          method: "HEAD",
          signal: AbortSignal.timeout(4000),
        });
        if (probe.ok) break;
      } catch {
        // Retry until tunnel edge propagates
      }
    }

    return await publishInstagramReelByUrl(publicUrl, caption);
  } finally {
    tunnel.stop();
    revokeTempVideo(token);
  }
}

async function uploadLocalVideoToPostiz(
  baseUrl: string,
  apiKey: string,
  videoPath: string
): Promise<{ id: string; path: string }> {
  const bytes = fs.readFileSync(videoPath);
  const filename = path.basename(videoPath) || "video.mp4";
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: "video/mp4" }), filename);

  const res = await fetch(`${baseUrl}/public/v1/upload`, {
    method: "POST",
    headers: { Authorization: apiKey },
    body: form,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Postiz video upload failed (${res.status}): ${errText}`);
  }

  const json = (await res.json()) as {
    id?: string;
    path?: string;
    url?: string;
  };
  const mediaPath = json.path || json.url;
  if (!json.id || !mediaPath) {
    throw new Error("Postiz upload succeeded but returned no media id/path.");
  }
  return { id: String(json.id), path: String(mediaPath) };
}

async function uploadLocalVideoToTikTokDrafts(
  videoPath: string
): Promise<{ publishId: string; status: string; failReason?: string }> {
  const token = await getValidTikTokAccessToken();
  if (!token) {
    throw new Error(
      "Connect your TikTok account in Plugins first to send videos to TikTok Drafts."
    );
  }

  const bytes = fs.readFileSync(videoPath);
  const videoSize = bytes.length;
  if (videoSize === 0) {
    throw new Error("Video file is empty.");
  }

  // TikTok allows single-chunk upload up to 64 MB; larger files use 10 MB chunks.
  const MAX_SINGLE_CHUNK = 64 * 1024 * 1024;
  const DEFAULT_CHUNK = 10 * 1024 * 1024;
  const chunkSize = videoSize <= MAX_SINGLE_CHUNK ? videoSize : DEFAULT_CHUNK;
  const totalChunkCount = Math.max(1, Math.floor(videoSize / chunkSize));

  const initRes = await fetch(
    "https://open.tiktokapis.com/v2/post/publish/inbox/video/init/",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
      },
      body: JSON.stringify({
        source_info: {
          source: "FILE_UPLOAD",
          video_size: videoSize,
          chunk_size: chunkSize,
          total_chunk_count: totalChunkCount,
        },
      }),
    }
  );

  const rawText = await initRes.text();
  let initJson: {
    data?: { publish_id?: string; upload_url?: string };
    error?: { code?: string; message?: string };
  } = {};
  try {
    initJson = JSON.parse(rawText);
  } catch {
    throw new Error(
      `TikTok returned unexpected response (HTTP ${initRes.status}): ${rawText.slice(0, 180)}`
    );
  }

  if (
    !initRes.ok ||
    (initJson.error?.code && initJson.error.code !== "ok") ||
    !initJson.data?.upload_url
  ) {
    const msg = initJson.error?.message || `HTTP ${initRes.status}`;
    if (/scope|permission|unauthorized|access_token/i.test(msg)) {
      throw new Error(
        `TikTok rejected upload (${msg}). Add the Content Posting API product & "video.upload" scope in developers.tiktok.com, then reconnect TikTok in Plugins.`
      );
    }
    throw new Error(`TikTok upload init failed: ${msg}`);
  }

  const uploadUrl = initJson.data.upload_url;
  const publishId = initJson.data.publish_id || "tiktok-draft";

  for (let i = 0; i < totalChunkCount; i++) {
    const start = i * chunkSize;
    const endExclusive =
      i === totalChunkCount - 1 ? videoSize : Math.min(videoSize, start + chunkSize);
    const chunk = bytes.subarray(start, endExclusive);
    const putRes = await fetch(uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": "video/mp4",
        "Content-Length": String(chunk.length),
        "Content-Range": `bytes ${start}-${endExclusive - 1}/${videoSize}`,
      },
      body: chunk,
    });
    const putBody = await putRes.text();
    const isLast = i === totalChunkCount - 1;
    const okStatus = isLast
      ? putRes.status === 201 || putRes.status === 200
      : putRes.status === 206 || putRes.status === 201 || putRes.status === 200;
    if (!okStatus) {
      throw new Error(`TikTok chunk upload failed (HTTP ${putRes.status}): ${putBody}`);
    }
  }

  // Poll TikTok publish status (up to ~30s) so we report the real state
  let finalStatus = "PROCESSING_UPLOAD";
  let failReason: string | undefined;
  for (let attempt = 0; attempt < 10; attempt++) {
    await new Promise((r) => setTimeout(r, 3000));
    try {
      const stRes = await fetch(
        "https://open.tiktokapis.com/v2/post/publish/status/fetch/",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json; charset=UTF-8",
          },
          body: JSON.stringify({ publish_id: publishId }),
        }
      );
      const stJson = (await stRes.json()) as {
        data?: { status?: string; fail_reason?: string };
      };
      if (stJson.data?.status) {
        finalStatus = stJson.data.status;
        failReason = stJson.data.fail_reason;
      }
      if (
        finalStatus === "SEND_TO_USER_INBOX" ||
        finalStatus === "PUBLISH_COMPLETE" ||
        finalStatus === "FAILED"
      ) {
        break;
      }
    } catch {
      // Continue polling
    }
  }

  if (finalStatus === "FAILED") {
    throw new Error(
      `TikTok rejected the video after upload (${failReason || "unknown reason"}).`
    );
  }

  return { publishId, status: finalStatus, failReason };
}

async function publishInstagramReelByUrl(
  videoUrl: string,
  caption: string
): Promise<{ mediaId: string }> {
  const db = readDb();
  const { accessToken, accountId } = db.settings.plugins.instagram;
  if (!accessToken || !accountId) {
    throw new Error(
      "Connect your Instagram Account ID and Meta Graph Access Token in Plugins first."
    );
  }

  const base = accessToken.startsWith("IGAA")
    ? "https://graph.instagram.com/v21.0"
    : "https://graph.facebook.com/v21.0";

  // 1. Create Reels media container
  const createParams = new URLSearchParams({
    media_type: "REELS",
    video_url: videoUrl,
    caption,
    access_token: accessToken,
  });
  const createRes = await fetch(`${base}/${encodeURIComponent(accountId)}/media`, {
    method: "POST",
    body: createParams,
  });
  const createJson = (await createRes.json()) as {
    id?: string;
    error?: { message?: string };
  };
  if (!createRes.ok || !createJson.id) {
    throw new Error(
      `Instagram container error: ${createJson.error?.message || `HTTP ${createRes.status}`}`
    );
  }

  const containerId = createJson.id;

  // 2. Poll container processing status (up to ~45s)
  for (let attempt = 0; attempt < 15; attempt++) {
    await new Promise((r) => setTimeout(r, 3000));
    const statusRes = await fetch(
      `${base}/${encodeURIComponent(containerId)}?fields=status_code,status&access_token=${encodeURIComponent(accessToken)}`
    );
    const statusJson = (await statusRes.json()) as {
      status_code?: string;
      status?: string;
    };
    if (statusJson.status_code === "FINISHED") break;
    if (statusJson.status_code === "ERROR" || statusJson.status_code === "EXPIRED") {
      throw new Error(`Instagram video processing failed (${statusJson.status || statusJson.status_code}).`);
    }
  }

  // 3. Publish container
  const pubParams = new URLSearchParams({
    creation_id: containerId,
    access_token: accessToken,
  });
  const pubRes = await fetch(
    `${base}/${encodeURIComponent(accountId)}/media_publish`,
    {
      method: "POST",
      body: pubParams,
    }
  );
  const pubJson = (await pubRes.json()) as {
    id?: string;
    error?: { message?: string };
  };
  if (!pubRes.ok || !pubJson.id) {
    throw new Error(
      `Instagram publish failed: ${pubJson.error?.message || `HTTP ${pubRes.status}`}`
    );
  }

  return { mediaId: pubJson.id };
}

export async function GET() {
  const db = readDb();
  const { postizApiUrl, postizApiKey, plugins } = db.settings;

  const direct = {
    tiktok: Boolean(plugins.tiktok.accessToken),
    instagram: Boolean(plugins.instagram.accessToken && plugins.instagram.accountId),
    youtube: Boolean(plugins.youtube.handle || plugins.youtube.channelUrl),
  };

  if (!postizApiUrl || !postizApiKey) {
    return NextResponse.json({
      connected: false,
      integrations: [],
      direct,
    });
  }

  try {
    const base = postizApiUrl.replace(/\/$/, "");
    const res = await fetch(`${base}/public/v1/integrations`, {
      headers: { Authorization: postizApiKey },
    });
    if (!res.ok) {
      return NextResponse.json({
        connected: false,
        error: `Postiz returned HTTP ${res.status}`,
        integrations: [],
        direct,
      });
    }
    const integrations = await res.json();
    return NextResponse.json({
      connected: true,
      integrations: Array.isArray(integrations) ? integrations : [],
      direct,
    });
  } catch (err) {
    return NextResponse.json({
      connected: false,
      error: err instanceof Error ? err.message : "Could not reach Postiz",
      integrations: [],
      direct,
    });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      cardId: string;
      platforms: Platform[];
      scheduledFor: string;
      publishTitle: string;
      publishCaption: string;
      mode: "local" | "postiz" | "tiktok-draft" | "instagram";
      postizIntegrationIds?: string[];
      videoPath?: string;
      publicVideoUrl?: string;
    };

    if (!body.cardId) {
      return NextResponse.json({ error: "cardId required" }, { status: 400 });
    }

    const db = readDb();
    const idx = db.cards.findIndex((c) => c.id === body.cardId);
    if (idx === -1) {
      return NextResponse.json({ error: "Card not found" }, { status: 404 });
    }

    const card = db.cards[idx];
    const job = (db.videoJobs || []).find(
      (j) => j.cardId === card.id && j.outputVideoPath
    );
    const resolvedVideoPath =
      body.videoPath?.trim() ||
      job?.outputVideoPath ||
      card.renderedVideoPath ||
      card.footagePath ||
      "";

    let postizPostId: string | undefined;
    let detailMessage: string | undefined;

    if (body.mode === "postiz") {
      const { postizApiUrl, postizApiKey } = db.settings;
      if (!postizApiUrl || !postizApiKey) {
        return NextResponse.json(
          { error: "Configure Postiz API URL & Key in Plugins first." },
          { status: 400 }
        );
      }

      const base = postizApiUrl.replace(/\/$/, "");
      const mediaItems: { id: string; path: string }[] = [];

      if (resolvedVideoPath && fs.existsSync(resolvedVideoPath)) {
        const uploaded = await uploadLocalVideoToPostiz(
          base,
          postizApiKey,
          resolvedVideoPath
        );
        mediaItems.push(uploaded);
      }

      const targetIds = body.postizIntegrationIds || [];
      if (targetIds.length === 0) {
        return NextResponse.json(
          {
            error:
              "No Postiz channels connected yet. Connect YouTube, Instagram, or TikTok inside your Postiz dashboard first.",
          },
          { status: 400 }
        );
      }

      const postRes = await fetch(`${base}/public/v1/posts`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: postizApiKey,
        },
        body: JSON.stringify({
          type: "schedule",
          date: body.scheduledFor,
          shortLink: false,
          tags: [],
          posts: targetIds.map((integrationId) => ({
            integration: { id: integrationId },
            value: [
              {
                content: `${body.publishTitle}\n\n${body.publishCaption}`.trim(),
                image: mediaItems,
              },
            ],
          })),
        }),
      });

      if (!postRes.ok) {
        const errText = await postRes.text();
        return NextResponse.json(
          { error: `Postiz publish failed (${postRes.status}): ${errText}` },
          { status: 502 }
        );
      }
      const postData = await postRes.json();
      postizPostId = String(postData?.id || postData?.[0]?.postId || "scheduled");
      detailMessage =
        mediaItems.length > 0
          ? "Uploaded MP4 and scheduled via Postiz"
          : "Scheduled text post via Postiz";
    } else if (body.mode === "tiktok-draft") {
      if (!resolvedVideoPath || !fs.existsSync(resolvedVideoPath)) {
        return NextResponse.json(
          {
            error:
              "Attach or render a local MP4 video first before uploading to TikTok Drafts.",
          },
          { status: 400 }
        );
      }
      const res = await uploadLocalVideoToTikTokDrafts(resolvedVideoPath);
      detailMessage =
        res.status === "SEND_TO_USER_INBOX" || res.status === "PUBLISH_COMPLETE"
          ? `Delivered to your TikTok app Inbox! Open TikTok -> Inbox -> System notifications (or Activity) to edit & save to Drafts.`
          : `Uploaded 100% to TikTok (status: ${res.status}). TikTok's Sandbox server is still processing it; check TikTok -> Inbox in a couple minutes.`;
    } else if (body.mode === "instagram") {
      const publicUrl = body.publicVideoUrl?.trim();
      const caption = `${body.publishTitle}\n\n${body.publishCaption}`.trim();

      if (publicUrl && /^https:\/\//i.test(publicUrl)) {
        const res = await publishInstagramReelByUrl(publicUrl, caption);
        detailMessage = `Published Reel to Instagram (ID: ${res.mediaId})`;
      } else if (resolvedVideoPath && fs.existsSync(resolvedVideoPath)) {
        const reqPort = Number(new URL(req.url).port) || 3000;
        const res = await publishLocalVideoToInstagramReel(
          resolvedVideoPath,
          caption,
          reqPort
        );
        detailMessage = `Published local MP4 as Instagram Reel (ID: ${res.mediaId})`;
      } else {
        return NextResponse.json(
          {
            error:
              "Attach a local MP4 video first (or paste a public HTTPS video URL) to publish to Instagram Reels.",
          },
          { status: 400 }
        );
      }
    }

    db.cards[idx] = {
      ...db.cards[idx],
      platforms: body.platforms?.length ? body.platforms : db.cards[idx].platforms,
      scheduledFor: body.scheduledFor,
      publishTitle: body.publishTitle,
      publishCaption: body.publishCaption,
      renderedVideoPath:
        resolvedVideoPath && resolvedVideoPath !== card.footagePath
          ? resolvedVideoPath
          : db.cards[idx].renderedVideoPath,
      postizPostId: postizPostId || db.cards[idx].postizPostId,
      stage: "scheduled",
      updatedAt: new Date().toISOString(),
    };
    writeDb(db);

    return NextResponse.json({
      card: db.cards[idx],
      mode: body.mode,
      postizPostId,
      message: detailMessage,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Publish failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
