import fs from "node:fs";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { sandbox } from "../helpers";
import { STRATEGY_THREAD } from "@/lib/threads";
import type { ProviderId, RoleModelConfig } from "@/lib/types";

// One invented creator across several sessions. Providers are stubbed at the network,
// so what is checked is the exact request each one would receive.
interface Sent { url: string; body: any; all: string }
const sent: Sent[] = [];
let reply = "Noted.";

const stub = () => vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body ?? "{}"));
  sent.push({ url: String(url), body, all: JSON.stringify(body) });
  return String(url).includes("anthropic")
    ? Response.json({ model: "claude-sonnet-5-6", content: [{ type: "thinking", thinking: "" }, { type: "text", text: reply }], stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 5 } })
    : Response.json({ model: "local", message: { content: reply }, done_reason: "stop" });
}));

let store: typeof import("@/lib/store");
let chat: typeof import("@/app/api/chat/route");
let memories: typeof import("@/app/api/brain/memories/route");
/** What closing and reopening the app does: nothing survives except the files. */
async function reopen() {
  vi.resetModules();
  store = await import("@/lib/store");
  chat = await import("@/app/api/chat/route");
  memories = await import("@/app/api/brain/memories/route");
}
function use(provider: ProviderId, model: string) {
  store.updateDb((db) => {
    db.settings.apiKeys.anthropic = "test-key-0123456789abcdef";
    for (const role of Object.keys(db.settings.roleModels)) {
      (db.settings.roleModels as Record<string, RoleModelConfig>)[role] = { provider, model };
    }
    return true;
  });
}
async function say(prompt: string, cardId: string, extra: object = {}) {
  const res = await chat.POST(new NextRequest("http://localhost/api/chat", {
    method: "POST", body: JSON.stringify({ prompt, cardId, role: "chief", ...extra }),
  }));
  return { status: res.status, body: await res.json(), sent: sent.at(-1)! };
}
async function memory(body: object) {
  const res = await memories.POST(new Request("http://localhost/api/brain/memories", { method: "POST", body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
}
const newest = () => store.readDb().memories![0];

beforeAll(async () => {
  sandbox();
  stub();
  await reopen();
  use("ollama", "llama3.2");
  for (const title of ["Clinic intake teardown", "Northwind sponsorship", "Invoice video"]) {
    store.addCard({ title, stage: "idea" } as never);
  }
});
afterEach(() => { reply = "Noted."; });
const card = (title: string) => store.readDb().cards.find((c) => c.title.startsWith(title))!.id;

it("holds a general conversation that starts nothing and belongs to no project", async () => {
  const { status, body } = await say("Should I make a video about invoices or edit the old one first?", STRATEGY_THREAD);
  expect(status).toBe(200);
  expect(body.replyMessage).toMatchObject({ sender: "chief", cardId: STRATEGY_THREAD });
  expect(body.replyMessage.context.provider).toBe("ollama");
  expect(store.readDb().videoJobs).toEqual([]);
  expect((await say("Cut this", STRATEGY_THREAD, { attachments: { footagePaths: ["/tmp/a.mp4"] } })).status).toBe(400);
});

it("remembers a preference after reopening, then follows the correction", async () => {
  const said = store.readDb().messages.find((m) => m.sender === "user")!;
  expect((await memory({ action: "save", text: "I prefer yellow captions in all caps.", kind: "preference", scope: "global", sourceId: said.id })).status).toBe(200);
  const old = newest();
  await reopen();
  expect((await say("How should the captions look?", card("Clinic"))).sent.all).toContain("yellow captions");

  expect((await memory({ action: "save", text: "I now prefer white captions in sentence case.", kind: "preference", scope: "global", replaces: old.id })).status).toBe(200);
  await reopen();
  const after = await say("How should the captions look now?", card("Invoice"));
  expect(after.sent.all).toContain("white captions");
  expect(after.sent.all).not.toContain("yellow captions");
  // Forgetting the correction must not bring the old preference back.
  const { id, updatedAt } = newest();
  expect(store.readDb().memories!.find((n) => n.id === old.id)?.replacedBy).toBe(id);
  expect((await memory({ action: "forget", id, updatedAt })).status).toBe(200);
  expect((await say("And captions?", card("Invoice"))).sent.all.split("yellow captions").length).toBe(1);
  expect((await memory({ action: "save", text: "I prefer white captions in sentence case.", scope: "global" })).status).toBe(200);
});

it("carries the conversation and notes to another provider", async () => {
  reply = "Open on the paper form.";
  await say("Let's go with the paper form as the opening shot.", card("Clinic"));
  await reopen();
  use("anthropic", "claude-sonnet-4-20250514");
  const { sent: request, body } = await say("What are we opening on?", card("Clinic"));
  expect(request.url).toContain("anthropic");
  expect(request.body.model).toBe("claude-sonnet-5-6");
  expect(request.body.messages.slice(-3).map((m: any) => m.role)).toEqual(["user", "assistant", "user"]);
  expect(JSON.stringify(request.body.messages)).toContain("paper form as the opening shot");
  expect(JSON.stringify(request.body.system)).toContain("white captions");
  expect(body.replyMessage.content).toBe("Open on the paper form.");
  expect(request.all).not.toContain("test-key");
});

it("keeps a client's private details inside that client's project", async () => {
  await say("Northwind pays a flat fee of £4,200 and it's under wraps until May.", card("Northwind"));
  await memory({ action: "save", text: "Northwind pays £4,200, unannounced until May.", scope: "project", cardId: card("Northwind") });
  await memory({ action: "save", text: "Cutter: never cover the client logo.", scope: "agent", agent: "editor" });

  expect((await say("Remind me of the fee?", card("Northwind"))).sent.all).toContain("4,200");
  for (const thread of [card("Invoice"), STRATEGY_THREAD]) {
    const { sent: request, body } = await say("What should I charge sponsors, and what do they pay me now?", thread);
    expect(request.all).not.toContain("4,200");
    expect(request.all).not.toContain("client logo");
    expect(body.replyMessage.context.memories.otherScopes).toBe(2);
    expect(JSON.stringify(body.replyMessage.context)).not.toMatch(/4,200|Northwind/);
  }
  // Naming the project is what brings it into the general conversation.
  expect((await say("What did we agree for the Northwind sponsorship?", STRATEGY_THREAD)).sent.all).toContain("4,200");
});

it("finds an old decision in a long project, and says what it can't see", async () => {
  const id = card("Clinic");
  store.updateDb((db) => {
    const at = (i: number) => new Date(Date.parse("2026-10-01") + i * 60_000).toISOString();
    const older = [
      { id: "decision", cardId: id, sender: "user" as const, content: "Thumbnails: my face got 5.3% and the paper form got 7.4%. So we go with the paper form.", createdAt: at(0) },
      ...Array.from({ length: 300 }, (_, i) => ({ id: `f${i}`, cardId: id, sender: i % 2 ? "chief" as const : "user" as const, content: `Pacing point ${i}. ${"The middle section needs another look. ".repeat(12)}`, createdAt: at(i + 1) })),
    ];
    db.messages = [...older, ...db.messages];
    return true;
  });
  await reopen();
  use("ollama", "llama3.2");
  const { body } = await say("Which thumbnail won, and by how much?", id);
  const request = sent.filter((s) => s.all.includes("Which thumbnail won")).at(-1)!;
  expect(request.all).toContain("7.4%");
  expect(request.all).toMatch(/earlier messages? (?:is|are) not shown/);
  expect(body.replyMessage.context.history.omitted).toBeGreaterThan(100);
  // It must fit the window it asks Ollama for, or Ollama silently drops the instructions.
  const { estimateTokens } = await import("@/lib/context-budget");
  const size = request.body.messages.reduce((n: number, m: any) => n + estimateTokens(m.content), 0);
  expect(size).toBeLessThan(request.body.options.num_ctx);
});

it("summarises what fell out of view, only from messages it can cite, and drops it when the chat is cleared", async () => {
  const id = card("Clinic");
  reply = JSON.stringify([{ text: "Chose the paper form thumbnail.", ids: ["decision"] }, { text: "Invented", ids: ["nope"] }]);
  const { refreshSummary } = await import("@/lib/thread-summary");
  store.updateDb((db) => { db.summaries = []; return true; });
  await refreshSummary(id, store.readDb().messages.filter((m) => m.cardId === id).slice(0, 40));
  const [summary] = store.readDb().summaries!;
  expect(summary.points.map((p) => p.text)).toEqual(["2026-10-01: Chose the paper form thumbnail."]);

  expect((await chat.DELETE(new NextRequest("http://localhost/api/chat", { method: "DELETE" }))).status).toBe(400);
  const others = store.readDb().messages.filter((m) => m.cardId !== id).length;
  await chat.DELETE(new NextRequest(`http://localhost/api/chat?cardId=${id}`, { method: "DELETE" }));
  expect(store.readDb().messages).toHaveLength(others);
  expect(store.readDb().summaries).toEqual([]);
});

it("exports everything and resets only what was shown", async () => {
  const json = await (await memories.GET(new Request("http://localhost/api/brain/memories"))).json();
  expect(json.memories).toHaveLength(store.readDb().memories!.length);
  expect(JSON.stringify(json)).not.toContain("test-key");
  const md = await (await memories.GET(new Request("http://localhost/api/brain/memories?format=md"))).text();
  expect(md).toContain("## Northwind sponsorship");
  expect((await memory({ action: "reset", scope: "project", cardId: card("Northwind"), expected: 9 })).status).toBe(400);
  expect((await memory({ action: "reset", scope: "project", cardId: card("Northwind"), expected: 1 })).body.changed).toBe(1);
  expect(store.readDb().memories!.some((n) => n.scope === "agent")).toBe(true);
  expect(fs.existsSync("data/db.json")).toBe(true);
});
