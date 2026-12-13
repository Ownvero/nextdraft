import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { publishingVault } from "./publishing-vault";
import { resolveSafeFile } from "./safe-paths";
import { tokensMatch } from "./session";

// These credentials are separate from YouTube analytics and never enter the
// dashboard snapshot, agent context, or a file type served by a media route.
type Client = { clientId: string; clientSecret: string };
type Pending = Client & { state: string; verifier: string; redirectUri: string; expires: number };
type Connection = Client & { channel: string; connectionId: string; refreshToken: string };
type Store = { pending?: Pending; exchanging?: string; connection?: Connection };
const scopes = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
];
const nonce = () => crypto.randomBytes(32).toString("base64url");
const { read, save, clear: disconnectYouTube } = publishingVault<Store>("youtube");
export { disconnectYouTube };
const reconnect = "Reconnect YouTube in Publish and grant both channel and upload permissions.";

export class YouTubeError extends Error {}

export function youtubeRedirectUri(req: Request) {
  const port = new URL(req.url).port;
  return "http://127.0.0.1" + (port ? ":" + port : "") + "/api/plugins/youtube/callback";
}

export function youtubeStatus(req: Request) {
  const { connection } = read();
  return {
    connected: !!connection,
    channel: connection?.channel,
    connectionId: connection?.connectionId,
    redirectUri: youtubeRedirectUri(req),
  };
}

export function beginYouTube(req: Request, body: Partial<Client>) {
  const clientId = typeof body?.clientId === "string" ? body.clientId.trim() : "";
  const clientSecret = typeof body?.clientSecret === "string" ? body.clientSecret.trim() : "";
  if (
    !/^[\w-]{1,255}\.apps\.googleusercontent\.com$/.test(clientId) ||
    !/^\S{1,512}$/.test(clientSecret)
  ) {
    throw new YouTubeError("Enter your Google Web application client ID and client secret.");
  }
  const pending: Pending = {
    clientId,
    clientSecret,
    state: crypto.randomBytes(32).toString("hex"),
    verifier: nonce(),
    redirectUri: youtubeRedirectUri(req),
    expires: Date.now() + 10 * 60_000,
  };
  save({ connection: read().connection, pending });
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: pending.redirectUri,
    response_type: "code",
    scope: scopes.join(" "),
    state: pending.state,
    access_type: "offline",
    prompt: "select_account consent",
    code_challenge_method: "S256",
    code_challenge: crypto.createHash("sha256").update(pending.verifier).digest("base64url"),
  });
  return { url: "https://accounts.google.com/o/oauth2/v2/auth?" + params };
}

async function googleTokens(client: Client, fields: Record<string, string>) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: client.clientId,
      client_secret: client.clientSecret,
      ...fields,
    }),
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new YouTubeError(reconnect);
  const tokens = await response.json();
  if (
    !tokens.access_token ||
    (tokens.scope && !scopes.every((s) => tokens.scope.split(" ").includes(s)))
  ) {
    throw new YouTubeError(reconnect);
  }
  return tokens as { access_token: string; refresh_token?: string; expires_in?: number };
}

export async function finishYouTube(req: Request) {
  const params = new URL(req.url).searchParams;
  const { connection, pending } = read();
  if (
    !pending ||
    !tokensMatch(params.get("state"), pending.state) ||
    pending.redirectUri !== youtubeRedirectUri(req)
  ) {
    throw new YouTubeError("This YouTube link is invalid or already used. Start again in Publish.");
  }
  // Consume even cancelled requests, before any network I/O. Never restore a
  // connection after the owner disconnects or starts another login.
  const exchanging = nonce();
  save({ connection, exchanging });
  const code = params.get("code");
  if (pending.expires <= Date.now() || params.has("error") || !code) {
    throw new YouTubeError("YouTube sign-in was cancelled or expired. Start again in Publish.");
  }
  const tokens = await googleTokens(pending, {
    code,
    redirect_uri: pending.redirectUri,
    grant_type: "authorization_code",
    code_verifier: pending.verifier,
  });
  if (!tokens.refresh_token) throw new YouTubeError(reconnect);
  const response = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", {
    headers: { Authorization: "Bearer " + tokens.access_token },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok)
    throw new YouTubeError("Enable YouTube Data API v3 and grant channel access in Google.");
  const channel = (await response.json()).items?.[0]?.snippet?.title;
  if (!channel || typeof channel !== "string")
    throw new YouTubeError("No YouTube channel found. Choose an account with a channel.");
  if (read().exchanging !== exchanging)
    throw new YouTubeError("The connection changed. Start again in Publish.");
  save({
    connection: {
      channel,
      connectionId: nonce(),
      refreshToken: tokens.refresh_token,
      clientId: pending.clientId,
      clientSecret: pending.clientSecret,
    },
  });
}

type Privacy = "private" | "unlisted" | "public";
type Options = {
  title: string;
  description: string;
  privacy: Privacy;
  madeForKids: boolean;
  expectedConnectionId?: string;
  onProgress?: (bytes: number, size: number) => void;
};
function isPrivacy(value: unknown): value is Privacy {
  return value === "private" || value === "unlisted" || value === "public";
}

function metadata(options: Options) {
  const { title, description, privacy, madeForKids } = options;
  if (
    typeof title !== "string" ||
    !title.trim() ||
    Array.from(title.trim()).length > 100 ||
    /[<>]/.test(title)
  ) {
    throw new YouTubeError("Enter a YouTube title of 1–100 characters without angle brackets.");
  }
  if (
    typeof description !== "string" ||
    Buffer.byteLength(description) > 5000 ||
    /[<>]/.test(description)
  ) {
    throw new YouTubeError("Use a YouTube description up to 5,000 UTF-8 bytes without angle brackets.");
  }
  if (!isPrivacy(privacy) || typeof madeForKids !== "boolean") {
    throw new YouTubeError("Select YouTube visibility and whether the video is made for kids.");
  }
  return {
    snippet: { title: title.trim(), description },
    status: { privacyStatus: privacy, selfDeclaredMadeForKids: madeForKids },
  };
}

function uploadFailure(status: number) {
  if (status === 401) return new YouTubeError(reconnect);
  if (status === 403 || status === 429)
    return new YouTubeError("Check YouTube upload permissions and quota in Google Cloud.");
  return new YouTubeError(
    "YouTube upload failed (HTTP " + status + "). Check YouTube Studio before retrying.",
  );
}

// Refresh on demand, including long uploads. A changed login must never
// redirect a confirmed upload to a different channel.
function authorization(connection: Connection) {
  let token = "";
  let validUntil = 0;
  const current = () => {
    const store = read();
    if (store.connection?.connectionId !== connection.connectionId) {
      throw new YouTubeError("YouTube account changed. Review the channel before uploading.");
    }
    return store;
  };
  return async () => {
    current();
    if (Date.now() >= validUntil) {
      const result = await googleTokens(connection, {
        refresh_token: connection.refreshToken,
        grant_type: "refresh_token",
      });
      const store = current();
      if (result.refresh_token) {
        connection.refreshToken = result.refresh_token;
        save({ ...store, connection });
      }
      token = result.access_token;
      validUntil = Date.now() + ((result.expires_in ?? 3600) - 60) * 1000;
    }
    return "Bearer " + token;
  };
}

const chunkSize = 8 * 1024 * 1024;
const uploadEndpoint = "https://www.googleapis.com/upload/youtube/v3/videos";

async function upload(file: fs.promises.FileHandle, options: Options) {
  const body = JSON.stringify(metadata(options));
  const { connection } = read();
  if (!connection) throw new YouTubeError(reconnect);
  if (
    options.expectedConnectionId !== undefined &&
    connection.connectionId !== options.expectedConnectionId
  ) {
    throw new YouTubeError("YouTube account changed. Review the channel before uploading.");
  }
  const { size, mtimeMs } = await file.stat();
  if (size > 256 * 1024 ** 3) throw new YouTubeError("Choose a YouTube video under 256 GiB.");
  const auth = authorization(connection);
  const init = await fetch(uploadEndpoint + "?uploadType=resumable&part=snippet,status", {
    method: "POST",
    body,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
    headers: {
      Authorization: await auth(),
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(size),
      "X-Upload-Content-Type": "video/mp4",
    },
  });
  if (!init.ok) throw uploadFailure(init.status);
  const location = init.headers.get("location");
  // Never forward a bearer token or video to an arbitrary redirect target.
  if (!location || !location.startsWith(uploadEndpoint + "?")) {
    throw new YouTubeError("YouTube did not return a valid upload session.");
  }

  let offset = 0;
  let failures = 0;
  let probe = false;
  while (offset < size) {
    if (failures > 3)
      throw new YouTubeError("YouTube stopped responding. Check YouTube Studio before retrying.");
    if (probe) await delay(500 * 2 ** failures);
    const length = probe ? 0 : Math.min(chunkSize, size - offset);
    const bytes = new Uint8Array(length);
    if (length && (await file.read(bytes, 0, length, offset)).bytesRead !== length) {
      throw new YouTubeError("The video changed during upload. Check the file before retrying.");
    }
    if ((await file.stat()).mtimeMs !== mtimeMs) {
      throw new YouTubeError("The video changed during upload. Verify your MP4 before retrying.");
    }
    const range = probe ? "*" : offset + "-" + (offset + length - 1);
    const response = await fetch(location, {
      method: "PUT",
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(240_000),
      headers: {
        Authorization: await auth(),
        "Content-Type": "video/mp4",
        "Content-Range": "bytes " + range + "/" + size,
      },
      body: bytes,
    }).catch(() => null);
    if (!response || [500, 502, 503, 504].includes(response.status)) {
      // A chunk may have reached Google despite the lost reply. Ask for
      // the acknowledged offset rather than resending or creating a duplicate.
      failures++;
      probe = true;
      continue;
    }
    if (response.status === 308) {
      const received = response.headers.get("range");
      const match = received?.match(/^bytes=0-(\d+)$/i);
      const next = !received ? 0 : match ? Number(match[1]) + 1 : NaN;
      if (!Number.isSafeInteger(next) || next < offset || next >= size || next > offset + chunkSize) {
        throw new YouTubeError(
          "YouTube returned an invalid upload offset. Check YouTube Studio before retrying.",
        );
      }
      if (next > offset) failures = 0;
      else if (!probe) failures++;
      offset = next;
      options.onProgress?.(offset, size);
      probe = false;
      continue;
    }
    if (!response.ok) throw uploadFailure(response.status);
    const result = await response.json();
    if (typeof result.id !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(result.id)) {
      throw new YouTubeError("No video ID returned. Check YouTube Studio before retrying.");
    }
    const privacy = result.status?.privacyStatus;
    return {
      id: result.id as string,
      url: "https://youtu.be/" + result.id,
      privacy: isPrivacy(privacy) ? privacy : "unknown",
    };
  }
  throw new YouTubeError("YouTube did not confirm the upload. Check YouTube Studio before retrying.");
}

export async function uploadYouTubeVideo(videoPath: string, options: Options) {
  try {
    const resolved = resolveSafeFile(videoPath, ["video"]);
    if (path.extname(resolved).toLowerCase() !== ".mp4")
      throw new YouTubeError("Choose an MP4 for YouTube.");
    const file = await fs.promises.open(resolved, "r");
    try {
      return await upload(file, options);
    } finally {
      await file.close();
    }
  } catch (err) {
    // Network and provider errors can contain session URIs and credentials.
    if (err instanceof YouTubeError) throw err;
    throw new YouTubeError(
      "Could not finish the YouTube upload. Check the MP4 and YouTube Studio before retrying.",
    );
  }
}
