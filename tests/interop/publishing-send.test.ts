import { beforeAll, expect, it, vi } from "vitest";
import path from "node:path";
import fs from "node:fs";
import { MP4_HEADER, sandbox } from "../helpers";

const youtube = vi.fn();
const x = vi.fn();
vi.mock("@/lib/youtube-publish", () => ({ uploadYouTubeVideo: youtube }));
vi.mock("@/lib/x-publish", () => ({ publishXVideo: x }));
let store: typeof import("@/lib/store");
let route: typeof import("@/app/api/publishing/send/route");
let stamp: string;
let cardId: string;
let videoPath: string;
beforeAll(async () => {
  const { home } = sandbox();
  store = await import("@/lib/store");
  route = await import("@/app/api/publishing/send/route");
  videoPath = path.join(home, "test.mp4");
  fs.writeFileSync(videoPath, MP4_HEADER);
  const { POST } = await import("@/app/api/publishing/preview/route");
  stamp = (
    await (
      await POST(
        new Request("http://localhost", { method: "POST", body: JSON.stringify({ videoPath }) }),
      )
    ).json()
  ).stamp;
  cardId = store.addCard({
    title: "Example",
    hook: "",
    platforms: [],
    stage: "idea",
    researchNotes: "",
    script: "",
    footagePath: "",
    editNotes: "",
  }).id;
});
function post(overrides: object) {
  return route.POST(
    new Request("http://localhost/api/publishing/send", {
      method: "POST",
      body: JSON.stringify({
        provider: "youtube",
        cardId,
        confirmed: true,
        stamp,
        videoPath,
        connectionId: "test",
        title: "My show",
        description: "Video",
        privacy: "private",
        madeForKids: false,
        ...overrides,
      }),
    }),
  );
}

it("rejects missing review, wrong paths, missing audience and unknown modes before upload", async () => {
  for (const change of [
    { confirmed: false },
    { stamp: "wrong" },
    { connectionId: "" },
    { videoPath: "" },
    { madeForKids: null },
    { privacy: "" },
    { provider: "other" },
  ]) {
    expect((await post(change)).ok).toBe(false);
  }
  expect(youtube).not.toHaveBeenCalled();
  expect(x).not.toHaveBeenCalled();
});

it("rejects duplicates while in flight, reports progress and saves actual visibility without scheduling", async () => {
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  youtube.mockImplementationOnce(async (_path, options) => {
    options.onProgress(10, 40);
    await pending;
    return { id: "unit", url: "https://youtu.be/unit", privacy: "private" };
  });
  const first = post({ privacy: "public" });
  await vi.waitFor(() => expect(youtube).toHaveBeenCalled());
  expect((await post({})).status).toBe(409);
  expect((await route.GET().json())[0].percent).toBe(25);
  finish();
  expect((await (await first).json()).recorded).toBe(true);
  expect(await route.GET().json()).toEqual([]);
  expect(store.readDb().cards[0]).toMatchObject({
    stage: "idea",
    uploads: [{ provider: "youtube", id: "unit", visibility: "private" }],
  });
});

it("clears failed transfers and sends the reviewed X account and independent caption", async () => {
  x.mockRejectedValueOnce(new Error("Provider offline"));
  expect((await post({ provider: "x", text: "Test" })).status).toBe(502);
  x.mockResolvedValueOnce({ id: "123", url: "https://x.com/i/status/123" });
  expect((await post({ provider: "x", text: "A separate caption" })).ok).toBe(true);
  expect(x).toHaveBeenLastCalledWith(
    expect.any(String),
    expect.objectContaining({ expectedConnectionId: "test", text: "A separate caption" }),
  );
  expect(store.readDb().cards[0].uploads).toHaveLength(2);
});

it("requires renewed review if the file is replaced after preview", async () => {
  fs.appendFileSync(videoPath, Buffer.alloc(32));
  expect((await post({})).status).toBe(409);
});
