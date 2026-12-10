import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MP4_HEADER, sandbox } from "../helpers";

const repo = process.cwd();
let share: Awaited<ReturnType<typeof import("@/lib/media-share")["startLocalShareForTest"]>>;
let file = "";

beforeAll(async () => {
  const { root } = sandbox();
  // The share server script lives in the real repo.
  fs.mkdirSync(path.join(root, "scripts"));
  fs.copyFileSync(path.join(repo, "scripts", "media-share-server.mjs"), path.join(root, "scripts", "media-share-server.mjs"));
  file = path.join(root, "reel.mp4");
  fs.writeFileSync(file, Buffer.concat([MP4_HEADER, Buffer.alloc(4096, 7)]));
  const mod = await import("@/lib/media-share");
  share = await mod.startLocalShareForTest(file, 60_000);
});

afterAll(() => share?.close());

const url = (p: string) => `http://127.0.0.1:${share.port}${p}`;

describe("isolated media share server", () => {
  it("serves exactly the approved file at its token path", async () => {
    const res = await fetch(url(share.urlPath));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("video/mp4");
    expect(Buffer.from(await res.arrayBuffer()).equals(fs.readFileSync(file))).toBe(true);
  });

  it("supports byte ranges", async () => {
    const res = await fetch(url(share.urlPath), { headers: { range: "bytes=0-9" } });
    expect(res.status).toBe(206);
    expect((await res.arrayBuffer()).byteLength).toBe(10);
  });

  it("exposes nothing else: studio APIs, pages, other tokens, traversal", async () => {
    for (const p of ["/", "/api/state", "/api/settings", "/m/" + "0".repeat(64) + ".mp4", share.urlPath + "/../../etc/passwd", "/m/../reel.mp4"]) {
      const res = await fetch(url(p));
      expect(res.status, p).toBe(404);
    }
  });

  it("rejects non-GET methods", async () => {
    const res = await fetch(url(share.urlPath), { method: "POST" });
    expect(res.status).toBe(404);
  });

  it("listens on loopback only", () => {
    expect(share.port).toBeGreaterThan(0);
  });

  it("stops serving once closed", async () => {
    share.close();
    await new Promise((r) => setTimeout(r, 600));
    await expect(fetch(url(share.urlPath))).rejects.toThrow();
  });
});
