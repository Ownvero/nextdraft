import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, POST } from "@/app/api/publishing/youtube/route";
import { GET as callback } from "@/app/api/plugins/youtube/callback/route";
import { uploadYouTubeVideo } from "@/lib/youtube-publish";
import { resolveSafeFile } from "@/lib/safe-paths";
import { MP4_HEADER, sandbox } from "../helpers";

const credentials = { clientId: "example.apps.googleusercontent.com", clientSecret: "example-secret" };
const base = "http://localhost:4999/api/publishing/youtube";
const redirect = "http://127.0.0.1:4999/api/plugins/youtube/callback";
const session = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=A";
const options = {
  title: "Studio notes",
  description: "My short",
  privacy: "unlisted",
  madeForKids: false,
} as const;
const network = vi.fn<typeof fetch>();
const access = "oauth-access";
const refresh = "oauth-refresh";
const oauth = "data/publishing/youtube.oauth";
let video: string;

async function start() {
  const r = await POST(new Request(base, { method: "POST", body: JSON.stringify(credentials) }));
  expect(r.status).toBe(200);
  const { url } = await r.json();
  expect(url).not.toContain(credentials.clientSecret);
  const params = new URL(url).searchParams;
  expect(params.get("redirect_uri")).toBe(redirect);
  expect(params.get("scope")).toContain("youtube.upload");
  expect(params.get("code_challenge_method")).toBe("S256");
  return {
    callbackUrl: redirect + "?code=auth-code&state=" + params.get("state"),
    challenge: params.get("code_challenge"),
  };
}

async function connect() {
  const { callbackUrl, challenge } = await start();
  network
    .mockResolvedValueOnce(Response.json({ access_token: access, refresh_token: refresh }))
    .mockResolvedValueOnce(Response.json({ items: [{ snippet: { title: "Channel" } }] }));
  const response = await callback(new Request(callbackUrl));
  expect(response.status).toBe(200);
  const verifier = (network.mock.calls[0][1]?.body as URLSearchParams).get("code_verifier")!;
  expect(createHash("sha256").update(verifier).digest("base64url")).toBe(challenge);
  const r = await GET(new Request(base));
  const status = await r.json();
  expect(status).toMatchObject({ connected: true, channel: "Channel", redirectUri: redirect });
  expect(Object.keys(status).sort()).toEqual(["channel", "connected", "connectionId", "redirectUri"]);
  expect((await callback(new Request(callbackUrl))).status).toBe(400);
  network.mockReset();
  return status.connectionId as string;
}

beforeAll(() => {
  const { root } = sandbox();
  video = path.join(root, "local.mp4");
  fs.writeFileSync(video, MP4_HEADER);
});

beforeEach(async () => {
  vi.stubGlobal("fetch", network);
  network.mockReset();
  await DELETE();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("YouTube connection", () => {
  it("uses a short-lived single-use login and never exposes tokens through status or media", async () => {
    await connect();
    if (process.platform !== "win32") expect(fs.statSync(oauth).mode & 0o777).toBe(0o600);
    expect(() => resolveSafeFile(path.resolve(oauth), ["project"])).toThrow();
    await DELETE();
    expect(fs.existsSync(oauth)).toBe(false);
    expect((await (await GET(new Request(base))).json()).connected).toBe(false);
  });

  it("rejects invalid, expired and cancelled states without exchanging a code", async () => {
    const { callbackUrl } = await start();
    expect((await callback(new Request(callbackUrl + "bad"))).status).toBe(400);
    const r = await callback(new Request(callbackUrl + "&error=cancel&error_description=untrusted"));
    expect(r.status).toBe(400);
    expect(await r.text()).not.toContain("untrusted");
    expect((await callback(new Request(callbackUrl))).status).toBe(400);
    const another = await start();
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 601_000);
    expect((await callback(new Request(another.callbackUrl))).status).toBe(400);
    expect(network).not.toHaveBeenCalled();
  });

  it("rejects partial consent without retaining a token", async () => {
    const { callbackUrl } = await start();
    network.mockResolvedValueOnce(
      Response.json({
        access_token: access,
        refresh_token: refresh,
        scope: "https://www.googleapis.com/auth/youtube.readonly",
      }),
    );
    expect((await callback(new Request(callbackUrl))).status).toBe(400);
    expect(network).toHaveBeenCalledTimes(1);
    expect(fs.readFileSync(oauth, "utf8")).not.toContain(refresh);
  });

  it("keeps an in-flight Google exchange from restoring a disconnected account", async () => {
    const { callbackUrl } = await start();
    network
      .mockImplementationOnce(async () => {
        await DELETE();
        return Response.json({ access_token: access, refresh_token: refresh });
      })
      .mockResolvedValueOnce(Response.json({ items: [{ snippet: { title: "Channel" } }] }));
    expect((await callback(new Request(callbackUrl))).status).toBe(400);
    expect(fs.existsSync(oauth)).toBe(false);
  });
});

describe("YouTube upload", () => {
  it("validates the video, title, audience, visibility and approved account before sending data", async () => {
    await connect();
    for (const invalid of [
      { title: "" },
      { title: "x".repeat(101) },
      { description: "<invalid>" },
      { description: "£".repeat(2501) },
      { madeForKids: undefined },
      { privacy: "" },
      { expectedConnectionId: "another-user" },
    ]) {
      await expect(
        uploadYouTubeVideo(video, { ...options, ...invalid } as typeof options),
      ).rejects.toThrow();
    }
    await expect(uploadYouTubeVideo(path.resolve(oauth), options)).rejects.toThrow();
    expect(network).not.toHaveBeenCalled();
  });

  it("refreshes credentials, streams acknowledged chunks and reports the actual YouTube visibility", async () => {
    const expectedConnectionId = await connect();
    const large = path.resolve("large.mp4");
    fs.writeFileSync(large, MP4_HEADER);
    fs.truncateSync(large, 8388612);
    network
      .mockResolvedValueOnce(Response.json({ access_token: access }))
      .mockResolvedValueOnce(new Response(null, { headers: { location: session } }))
      .mockResolvedValueOnce(new Response(null, { status: 308, headers: { Range: "bytes=0-8388607" } }))
      .mockResolvedValueOnce(Response.json({ id: "a_b-c", status: { privacyStatus: "private" } }));
    const result = await uploadYouTubeVideo(large, { ...options, expectedConnectionId });
    expect(result).toEqual({ id: "a_b-c", url: "https://youtu.be/a_b-c", privacy: "private" });
    expect((network.mock.calls[0][1]?.body as URLSearchParams).get("refresh_token")).toBe(refresh);
    expect(JSON.parse(network.mock.calls[1][1]?.body as string)).toEqual({
      snippet: { title: options.title, description: options.description },
      status: { privacyStatus: "unlisted", selfDeclaredMadeForKids: false },
    });
    expect(network.mock.calls[2][1]?.headers).toMatchObject({
      "Content-Range": "bytes 0-8388607/8388612",
    });
    expect(network.mock.calls[3][1]?.headers).toMatchObject({
      "Content-Range": "bytes 8388608-8388611/8388612",
    });
  });

  it("queries received bytes when a reply is lost instead of starting a duplicate upload", async () => {
    await connect();
    network
      .mockResolvedValueOnce(Response.json({ access_token: access }))
      .mockResolvedValueOnce(new Response(null, { headers: { location: session } }))
      .mockRejectedValueOnce(new Error("interrupted"))
      .mockResolvedValueOnce(Response.json({ id: "ok", status: { privacyStatus: "unlisted" } }));
    expect((await uploadYouTubeVideo(video, options)).id).toBe("ok");
    expect(network.mock.calls[3][1]?.headers).toMatchObject({
      "Content-Range": "bytes */" + MP4_HEADER.length,
    });
  });

  it("stops before sending video bytes if the owner disconnects during setup", async () => {
    await connect();
    network
      .mockResolvedValueOnce(Response.json({ access_token: access }))
      .mockImplementationOnce(async () => {
        await DELETE();
        return new Response(null, { headers: { location: session } });
      });
    await expect(uploadYouTubeVideo(video, options)).rejects.toThrow(/account changed/);
    expect(network).toHaveBeenCalledTimes(2);
  });

  it("does not follow foreign session addresses or echo Google errors", async () => {
    await connect();
    network
      .mockResolvedValueOnce(Response.json({ access_token: access }))
      .mockResolvedValueOnce(
        new Response(null, { headers: { location: "https://evil.test/" + access } }),
      );
    await expect(uploadYouTubeVideo(video, options)).rejects.toThrow("valid upload session");
    expect(network).toHaveBeenCalledTimes(2);
    network.mockRejectedValueOnce(new Error(refresh));
    await expect(uploadYouTubeVideo(video, options)).rejects.not.toThrow(refresh);
  });
});
