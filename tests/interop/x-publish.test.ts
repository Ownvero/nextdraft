import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GET, POST, DELETE } from "@/app/api/publishing/x/route";
import { GET as callback } from "@/app/api/plugins/x/callback/route";
import { publishXVideo } from "@/lib/x-publish";
import { sandbox, MP4_HEADER } from "../helpers";

const endpoint = "http://localhost:3095/api/publishing/x";
const redirectUri = "http://127.0.0.1:3095/api/plugins/x/callback";
const clientId = "public-client-id";
const fixture = { access_token: "access-test", refresh_token: "refresh-test", expires_in: 7200 };
const api = vi.fn<typeof fetch>();
const mediaId = "1234567890123456789";
const video = (state: string) =>
  Response.json({
    data: { id: mediaId, processing_info: { state, check_after_secs: 1 } },
  });
let file: string;

beforeAll(() => {
  const { root } = sandbox();
  file = path.join(root, "test.mp4");
  fs.writeFileSync(file, MP4_HEADER);
  vi.stubGlobal("fetch", api);
});

afterEach(() => {
  DELETE();
  api.mockReset();
});

async function authorize() {
  const response = await POST(
    new Request(endpoint, { method: "POST", body: JSON.stringify({ clientId }) }),
  );
  const { url } = await response.json();
  const params = new URL(url).searchParams;
  return { params, request: new Request(redirectUri + "?state=" + params.get("state") + "&code=demo") };
}

async function connect(expires_in = 7200) {
  const { request, params } = await authorize();
  api
    .mockResolvedValueOnce(Response.json({ ...fixture, expires_in }))
    .mockResolvedValueOnce(Response.json({ data: { username: "studio" } }));
  expect((await callback(request)).ok).toBe(true);
  const status = await GET(new Request(endpoint)).json();
  return { params, request, status };
}

describe("X OAuth", () => {
  it("requires one valid state and uses a loopback callback, opaque ID and PKCE", async () => {
    const invalid = new Request(redirectUri + "?state=bad&code=demo");
    await authorize();
    expect((await callback(invalid)).status).toBe(400);
    expect(api).not.toHaveBeenCalled();
    const { params, request, status } = await connect();
    expect(params.get("redirect_uri")).toBe(redirectUri);
    expect(params.get("scope")?.split(" ")).toContain("media");
    expect(params.get("code_challenge_method")).toBe("S256");
    const grant = api.mock.calls[0][1]?.body as URLSearchParams;
    expect(grant.get("client_id")).toBe(clientId);
    expect(createHash("sha256").update(grant.get("code_verifier")!).digest("base64url")).toBe(
      params.get("code_challenge"),
    );
    expect(status).toEqual({
      connected: true,
      connectionId: expect.any(String),
      account: "@studio",
      redirectUri,
    });
    expect((await callback(request)).status).toBe(400);
    expect(api).toHaveBeenCalledTimes(2);
    expect(DELETE().ok).toBe(true);
    expect(await GET(new Request(endpoint)).json()).toEqual({ connected: false, redirectUri });
  });

  it("rejects an expired state and keeps a rejected token response private", async () => {
    const { request } = await authorize();
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 700_000);
    try {
      expect((await callback(request)).ok).toBe(false);
      expect(api).not.toHaveBeenCalled();
    } finally {
      now.mockRestore();
    }
    api.mockResolvedValueOnce(new Response("do-not-leak", { status: 401 }));
    const res = await callback((await authorize()).request);
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain("do-not-leak");
  });

  it("cannot resurrect credentials after disconnect during sign-in", async () => {
    const { request } = await authorize();
    api.mockResolvedValueOnce(Response.json(fixture)).mockImplementationOnce(async () => {
      DELETE();
      return Response.json({ data: { username: "studio" } });
    });
    expect((await callback(request)).ok).toBe(false);
    expect((await GET(new Request(endpoint)).json()).connected).toBe(false);
  });
});

describe("X media and post delivery", () => {
  it("refreshes the grant, chunks an MP4, waits for processing and posts exactly once", async () => {
    const { status } = await connect(20);
    const big = path.join(path.dirname(file), "two-segments.mp4");
    const bytes = Buffer.concat([MP4_HEADER, Buffer.alloc(3 * 1024 * 1024, 5)]);
    fs.writeFileSync(big, bytes);
    api
      .mockClear()
      .mockResolvedValueOnce(Response.json({ ...fixture, access_token: "refreshed" }))
      .mockResolvedValueOnce(Response.json({ data: { id: mediaId } }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json({ data: { expires_at: 100 } }))
      .mockResolvedValueOnce(video("in_progress"))
      .mockResolvedValueOnce(video("succeeded"))
      .mockResolvedValueOnce(Response.json({ data: { id: "12345" } }));
    const result = await publishXVideo(big, {
      text: "Hello",
      expectedConnectionId: status.connectionId,
    });
    expect(result.url).toBe("https://x.com/i/status/12345");
    expect(api.mock.calls.map(([url]) => String(url).replace("https://api.x.com/2", ""))).toEqual([
      "/oauth2/token",
      "/media/upload/initialize",
      "/media/upload/" + mediaId + "/append",
      "/media/upload/" + mediaId + "/append",
      "/media/upload/" + mediaId + "/finalize",
      "/media/upload?command=STATUS&media_id=" + mediaId,
      "/tweets",
    ]);
    expect((api.mock.calls[0][1]?.body as URLSearchParams).get("refresh_token")).toBe("refresh-test");
    const body = (index: number) => JSON.parse(String(api.mock.calls[index][1]?.body));
    expect(body(1)).toMatchObject({ media_category: "tweet_video", total_bytes: bytes.length });
    expect([body(2).segment_index, body(3).segment_index]).toEqual([0, 1]);
    expect(Buffer.concat([2, 3].map((i) => Buffer.from(body(i).media, "base64"))).equals(bytes)).toBe(
      true,
    );
    expect(api.mock.calls[5][1]?.method).toBe("GET");
    expect(api.mock.calls[6][1]?.headers).toMatchObject({ Authorization: "Bearer refreshed" });
    expect(body(6)).toEqual({ text: "Hello", media: { media_ids: [mediaId] } });
  });

  it("stops before a post when processing fails or a different account was selected", async () => {
    await connect();
    api
      .mockClear()
      .mockResolvedValueOnce(Response.json({ data: { id: mediaId } }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(video("failed"));
    await expect(publishXVideo(file, { text: "", expectedConnectionId: "other" })).rejects.toThrow(
      /account/,
    );
    await expect(publishXVideo(file, { text: "x".repeat(281) })).rejects.toThrow(/280/);
    expect(api).not.toHaveBeenCalled();
    await expect(publishXVideo(file, { text: "" })).rejects.toThrow(/process/);
    expect(api).toHaveBeenCalledTimes(3);
  });

  it("never resends an unconfirmed final post", async () => {
    await connect();
    api
      .mockClear()
      .mockResolvedValueOnce(Response.json({ data: { id: mediaId } }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(Response.json({ data: { id: mediaId } }))
      .mockResolvedValueOnce(new Response("private X diagnostic", { status: 503 }));
    await expect(publishXVideo(file, { text: "Test" })).rejects.toThrow(/Check your account/);
    expect(api).toHaveBeenCalledTimes(4);
  });

  it("cancels publication when the creator disconnects during transfer", async () => {
    await connect();
    api
      .mockClear()
      .mockResolvedValueOnce(Response.json({ data: { id: mediaId } }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockImplementationOnce(async () => {
        DELETE();
        return video("succeeded");
      });
    await expect(publishXVideo(file, { text: "Test" })).rejects.toThrow(/disconnected/);
    expect(api).toHaveBeenCalledTimes(3);
  });
});
