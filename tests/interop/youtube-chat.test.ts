import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sandbox } from "../helpers";

let agents: typeof import("@/lib/agents");
let store: typeof import("@/lib/store");
let settingsRoute: typeof import("@/app/api/settings/route");
let analytics: typeof import("@/app/api/analytics/route");

type Part = { text: { content: string }; accessibilityLabel?: string };
const pageWith = (parts: Part[]) => `<script>var ytInitialData = ${JSON.stringify({
  metadata: { channelMetadataRenderer: { title: "My Channel", externalId: "UC123" } },
  header: { pageHeaderRenderer: { content: { pageHeaderViewModel: { metadata: { contentMetadataViewModel: {
    metadataRows: [{ metadataParts: parts }],
  } } } } } },
})};</script>`;
const page = pageWith([{ text: { content: "662 subscribers" } }, { text: { content: "10 videos" } }]);
const entry = (id: string, title: string, date: string) => `<entry><yt:videoId>${id}</yt:videoId><title>${title}</title>
<link rel="alternate" href="https://www.youtube.com/watch?v=${id}"/><published>${date}T10:00:00+00:00</published>
<media:description>About &quot;it&quot;</media:description><media:starRating count="7" average="5.00"/><media:statistics views="120"/></entry>`;
const feed = entry("old", "Older", "2026-11-01") + entry("new", "Tips &amp; Tricks", "2026-12-11");

function mockYouTube(feedStatus = 200) {
  const fetchMock = vi.fn(async (url: string | URL | Request, _init?: RequestInit) =>
    String(url).includes("feeds/videos.xml") ? new Response(feed, { status: feedStatus }) : new Response(page));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function save(patch: object) {
  const { NextRequest } = await import("next/server");
  const res = await settingsRoute.PUT(new NextRequest("http://localhost:3000/api/settings", {
    method: "PUT", body: JSON.stringify(patch),
  }));
  expect(res.status).toBe(200);
}

beforeAll(async () => {
  sandbox();
  store = await import("@/lib/store");
  agents = await import("@/lib/agents");
  settingsRoute = await import("@/app/api/settings/route");
  analytics = await import("@/app/api/analytics/route");
});
afterEach(() => vi.unstubAllGlobals());

describe("YouTube connection", () => {
  it("shows on the dashboard as soon as it is saved, and survives a model change", async () => {
    mockYouTube();
    const { NextRequest } = await import("next/server");
    const get = async () => (await analytics.GET(new NextRequest("http://localhost:3000/api/analytics"))).json();
    expect((await get()).youtube.connected).toBe(false);
    await save({ plugins: { youtube: { handle: "@me", connected: true } } });
    expect((await get()).youtube).toMatchObject({ connected: true, profile: { subscriberCount: 662 } });
    await save({ roleModels: { editor: { provider: "claude-cli", model: "sonnet" } } });
    expect(store.readDb().settings.plugins.youtube.handle).toBe("@me");
  });

  it("gives Director the newest uploads and overrides an earlier 'not connected'", async () => {
    const fetchMock = mockYouTube();
    const context = await agents.buildLiveSocialContext("ok youtubes there now check it");
    expect(context).toContain("- YouTube: connected");
    expect(context).toContain("replaces anything said earlier");
    expect(context).toContain('[2026-12-11] "Tips & Tricks" | views: 120 | likes: 7');
    expect(context.indexOf("Tips & Tricks")).toBeLessThan(context.indexOf("Older"));
    const headers = fetchMock.mock.calls[0][1]?.headers as Record<string, string>;
    expect(headers.Cookie).toBe("SOCS=CAI");
  });

  it.each([
    ["66210", "662 subscribers, 10 videos", 662, 10],
    ["530M1K", "530 million subscribers, 1K videos", 530_000_000, 1000],
    ["5.2K1,204", "5.2 thousand subscribers, 1,204 videos", 5200, 1204],
  ])("reads the stats from YouTube's icon-only header (%s)", async (content, accessibilityLabel, subscriberCount, videoCount) => {
    vi.stubGlobal("fetch", async () =>
      new Response(pageWith([{ text: { content: "@me" } }, { text: { content }, accessibilityLabel }])));
    const { fetchLiveYouTubeData } = await import("@/lib/youtube");
    expect((await fetchLiveYouTubeData()).profile).toMatchObject({ handle: "@me", subscriberCount, videoCount });
  });

  it("says the read failed, not that the channel is disconnected", async () => {
    mockYouTube(500);
    const context = await agents.buildLiveSocialContext("latest youtube video");
    expect(context).toContain("- YouTube: connected");
    expect(context).toContain("The channel IS connected, but YouTube could not be read just now");
    expect(context).toContain("662 subscribers");
  });

  it("recognises short follow-ups without pulling accounts into unrelated chats", () => {
    expect(agents.wantsSocialData("check it again now", ["Can you see my YouTube?"])).toBe(true);
    expect(agents.wantsSocialData("check it again now", ["Write a pitch email"])).toBe(false);
    expect(agents.wantsSocialData("hello")).toBe(false);
  });
});
