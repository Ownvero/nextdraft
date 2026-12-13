import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { publishingVault } from "./publishing-vault";
import { resolveSafeFile } from "./safe-paths";
import { tokensMatch } from "./session";

const SCOPE = "tweet.read tweet.write users.read media offline.access";
const CHUNK_SIZE = 3 * 1024 * 1024;
const MAX_BYTES = 512 * 1024 * 1024;
const API = "https://api.x.com/2";
const RECONNECT = "Reconnect your X account in Publish and try again.";

export class XPublishError extends Error {}

type Grant = {
  access: string;
  refresh: string;
  expiresAt: number;
};
type Connection = Grant & { id: string; account: string; clientId: string };
type Vault = {
  pending?: {
    clientId: string;
    state: string;
    verifier: string;
    redirectUri: string;
    expiresAt: number;
  };
  exchanging?: string;
  connection?: Connection;
};

const { read: readVault, save: saveVault, clear: disconnectX } = publishingVault<Vault>("x");
export { disconnectX };

export function xStatus() {
  const { connection } = readVault();
  return connection
    ? { connected: true, account: connection.account, connectionId: connection.id }
    : { connected: false };
}

export function xRedirectUri(requestUrl: string) {
  const port = new URL(requestUrl).port;
  return "http://127.0.0.1" + (port ? ":" + port : "") + "/api/plugins/x/callback";
}

export function beginXAuthorization(clientId: unknown, requestUrl: string) {
  if (typeof clientId !== "string" || !/^[a-zA-Z0-9._:=-]{8,512}$/.test(clientId.trim())) {
    throw new XPublishError("Enter your X Native App OAuth 2.0 Client ID.");
  }
  const redirectUri = xRedirectUri(requestUrl);
  const verifier = randomBytes(48).toString("base64url");
  const state = randomBytes(32).toString("hex");
  const id = clientId.trim();
  saveVault({
    connection: readVault().connection,
    pending: { clientId: id, state, verifier, redirectUri, expiresAt: Date.now() + 600_000 },
  });
  const params = new URLSearchParams({
    response_type: "code",
    client_id: id,
    redirect_uri: redirectUri,
    scope: SCOPE,
    state,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  });
  return "https://x.com/i/oauth2/authorize?" + params;
}

// No redirects with credentials, provider response bodies in errors, or automatic retries
// of a post whose delivery is uncertain.
async function request<T>(endpoint: string, options: RequestInit, action: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API + endpoint, {
      ...options,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw new XPublishError("Could not reach X during " + action + ". Check X before trying again.");
  }
  if (endpoint === "/tweets" && res.status >= 500) {
    throw new XPublishError("X did not confirm publication. Check your account before retrying.");
  }
  if (res.status === 401) throw new XPublishError(RECONNECT);
  if (res.status === 402) throw new XPublishError("Check API credits in the X Developer Console.");
  if (res.status === 429) throw new XPublishError("X rate limit reached. Wait before trying again.");
  if (res.status === 403) {
    throw new XPublishError(
      "X denied " + action + ". Check app permissions, API access and video limits.",
    );
  }
  if (!res.ok) {
    const tip = endpoint === "/tweets" ? " Check the post length, links and video limits." : "";
    throw new XPublishError("X rejected " + action + " (HTTP " + res.status + ")." + tip);
  }
  if (endpoint.endsWith("/append")) {
    await res.body?.cancel();
    return undefined as T;
  }
  try {
    return (await res.json()) as T;
  } catch {
    throw new XPublishError("X did not confirm " + action + ". Check your account before retrying.");
  }
}

async function grant(clientId: string, fields: Record<string, string>): Promise<Grant> {
  const token = await request<{
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  }>(
    "/oauth2/token",
    {
      method: "POST",
      body: new URLSearchParams({ client_id: clientId, ...fields }),
    },
    "sign-in",
  );
  if (!token?.access_token || !token.expires_in || token.expires_in < 1)
    throw new XPublishError(RECONNECT);
  const scopes = token.scope?.split(" ");
  if (
    scopes &&
    (!scopes.includes("tweet.write") || !(scopes.includes("media") || scopes.includes("media.write")))
  ) {
    throw new XPublishError("Grant both posting and media permissions in X.");
  }
  return {
    access: token.access_token,
    refresh: token.refresh_token || fields.refresh_token || "",
    expiresAt: Date.now() + token.expires_in * 1000,
  };
}

export async function completeXAuthorization(requestUrl: string) {
  const params = new URL(requestUrl).searchParams;
  const { connection, pending } = readVault();
  if (
    !pending ||
    !tokensMatch(params.get("state"), pending.state) ||
    pending.expiresAt < Date.now() ||
    pending.redirectUri !== xRedirectUri(requestUrl)
  ) {
    throw new XPublishError("This X sign-in has expired or is invalid. Start again in Nextdraft.");
  }
  // Consume state before any await, including if the creator declined the request.
  const id = randomBytes(16).toString("hex");
  saveVault({ connection, exchanging: id });
  const code = params.get("code");
  if (!code || params.has("error")) throw new XPublishError("X sign-in was cancelled.");
  const tokens = await grant(pending.clientId, {
    grant_type: "authorization_code",
    code,
    redirect_uri: pending.redirectUri,
    code_verifier: pending.verifier,
  });
  const me = await request<{ data?: { username?: string } }>(
    "/users/me",
    {
      headers: { Authorization: "Bearer " + tokens.access },
    },
    "account lookup",
  );
  const username = me?.data?.username;
  if (!username || !/^\w{1,15}$/.test(username))
    throw new XPublishError("X did not confirm your account.");
  if (readVault().exchanging !== id) throw new XPublishError("This X sign-in is no longer active.");
  saveVault({ connection: { ...tokens, id, account: "@" + username, clientId: pending.clientId } });
}

function active(expectedId?: string) {
  const { connection } = readVault();
  if (!connection || (expectedId !== undefined && expectedId !== connection.id)) {
    throw new XPublishError(
      "X account disconnected or changed. Refresh Publish and confirm the account.",
    );
  }
  return connection;
}

async function authorization(id: string) {
  const connection = active(id);
  if (connection.expiresAt > Date.now() + 60_000) return "Bearer " + connection.access;
  if (!connection.refresh) throw new XPublishError(RECONNECT);
  const tokens = await grant(connection.clientId, {
    grant_type: "refresh_token",
    refresh_token: connection.refresh,
  });
  const latest = readVault();
  if (latest.connection?.id !== id) throw new XPublishError(RECONNECT);
  saveVault({ ...latest, connection: { ...connection, ...tokens } });
  return "Bearer " + tokens.access;
}

type MediaResponse = {
  data?: {
    id?: string;
    processing_info?: { state: string; check_after_secs?: number };
  };
};

export async function publishXVideo(
  videoPath: string,
  options: {
    text: string;
    expectedConnectionId?: string;
    onProgress?: (bytes: number, size: number) => void;
  },
) {
  const file = resolveSafeFile(videoPath, ["video"]);
  if (path.extname(file).toLowerCase() !== ".mp4") throw new XPublishError("Choose an MP4 video for X.");
  if (typeof options.text !== "string") throw new XPublishError("Invalid X caption.");
  const text = options.text.trim();
  if (Array.from(text).length > 280)
    throw new XPublishError("Shorten the X caption to 280 characters or fewer.");
  const { id } = active(options.expectedConnectionId);

  async function send<T>(endpoint: string, action: string, body?: unknown, method = "POST") {
    const token = await authorization(id);
    return request<T>(
      endpoint,
      {
        method,
        headers: {
          Authorization: token,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      action,
    );
  }
  // Open once, before any network calls. A new file at the same path must
  // never replace the MP4 that the creator approved while X prepares the upload.
  const handle = await fs.promises.open(file, "r");
  try {
    const { size, mtimeMs } = await handle.stat();
    if (size > MAX_BYTES) throw new XPublishError("Choose an MP4 of 512 MB or less for X.");
    const init = await send<MediaResponse>("/media/upload/initialize", "upload setup", {
      media_type: "video/mp4",
      media_category: "tweet_video",
      total_bytes: size,
    });
    const mediaId = init?.data?.id;
    if (typeof mediaId !== "string" || !/^\d{1,19}$/.test(mediaId))
      throw new XPublishError("X did not return a media ID.");
    const uri = "/media/upload/" + mediaId;
    let index = 0;
    let bytes = 0;
    for await (const chunk of handle.createReadStream({
      highWaterMark: CHUNK_SIZE,
      end: size - 1,
      autoClose: false,
    })) {
      await send(uri + "/append", "video transfer", {
        media: chunk.toString("base64"),
        segment_index: index++,
      });
      bytes += chunk.length;
      options.onProgress?.(bytes, size);
    }
    if (bytes !== size || (await handle.stat()).mtimeMs !== mtimeMs) {
      throw new XPublishError("The video changed during transfer. Check the file and try again.");
    }
    let result = await send<MediaResponse>(uri + "/finalize", "video finalization");
    if (result?.data?.id !== mediaId) throw new XPublishError("X did not confirm video transfer.");
    const deadline = Date.now() + 600_000;
    let info = result.data.processing_info;
    while (info && info.state !== "succeeded") {
      if (!["pending", "in_progress"].includes(info.state)) {
        throw new XPublishError("X could not process this video. Check the MP4 format and duration.");
      }
      const delay = Math.max(1, info.check_after_secs || 2) * 1000;
      if (Date.now() + delay > deadline)
        throw new XPublishError("X processing timed out. No post was created.");
      await wait(delay);
      result = await send<MediaResponse>(
        "/media/upload?command=STATUS&media_id=" + mediaId,
        "processing check",
        undefined,
        "GET",
      );
      info = result?.data?.processing_info;
      if (!info || result.data?.id !== mediaId)
        throw new XPublishError("X did not confirm video processing.");
    }
    const post = await send<{ data?: { id?: string } }>("/tweets", "post creation", {
      ...(text ? { text } : {}),
      media: { media_ids: [mediaId] },
    });
    const postId = post?.data?.id;
    if (typeof postId !== "string" || !/^\d{1,19}$/.test(postId)) {
      throw new XPublishError("X did not confirm publication. Check your account before retrying.");
    }
    return { id: postId, url: "https://x.com/i/status/" + postId };
  } finally {
    await handle.close();
  }
}
