import { beforeAll, it, expect, vi } from "vitest";
import { sandbox } from "../helpers";
import { memorySuggestions } from "@/lib/creator-memory";
import type { ChatMessage } from "@/lib/types";
import { routeProjectChat } from "@/lib/chat-routing";

const calls: { systemPrompt: string; strategy: boolean }[] = [];
vi.mock("@/lib/llm", () => ({
  callLlm: async (opts: (typeof calls)[number]) => {
    calls.push(opts);
    return { text: "Example", provider: "demo", model: "test" };
  },
}));
let store: typeof import("@/lib/store");
let submit: typeof import("@/app/api/brain/memories/route").POST;
const input = (text: string, sender: ChatMessage["sender"] = "user"): ChatMessage => ({
  id: text.slice(0, 10),
  sender,
  content: text,
  cardId: "other",
  createdAt: new Date().toISOString(),
});
const decision = input("I prefer talking points. This part is private.");
const save = (data: object) =>
  submit(
    new Request("http://localhost/api/brain/memories", { method: "POST", body: JSON.stringify(data) }),
  );

beforeAll(async () => {
  sandbox();
  store = await import("@/lib/store");
  submit = (await import("@/app/api/brain/memories/route")).POST;
  store.updateDb((db) => db.messages.push(decision));
});

it("suggests local creator preferences without accepting agents, secrets or dismissed items", () => {
  const suggestions = memorySuggestions(
    [
      decision,
      input("My audience is analysts.", "chief"),
      input("Remember my password is test"),
      input("My goal is to sell these?"),
    ],
    [],
    [],
  );
  expect(suggestions).toEqual([{ sourceId: decision.id, text: "I prefer talking points." }]);
  expect(memorySuggestions([decision], [], [decision.id])).toEqual([]);
});

it("keeps editing requests conversational in Strategy mode even in a video project", () => {
  expect(
    routeProjectChat({ prompt: "@cutter trim the intro", strategyMode: true, hasProjectVideo: true }),
  ).toEqual({ action: "chat", role: "chief" });
});

it("shares only approved notes with another project's chat and allows editing and forgetting", async () => {
  const { runAgentTurn } = await import("@/lib/agents");
  const prompt = "Discuss my direction";
  const turn = () => runAgentTurn(prompt, "chief", "different", [], true);
  await turn();
  expect(calls.at(-1)?.systemPrompt).not.toContain("talking points");
  const text = "Open with a customer question.";
  expect((await save({ action: "save", text, sourceId: decision.id })).ok).toBe(true);
  const note = store.readDb().memories![0];
  await turn();
  expect(calls.at(-1)?.strategy).toBe(true);
  expect(calls.at(-1)?.systemPrompt).toContain(text);
  expect(calls.at(-1)?.systemPrompt).not.toContain("This part is private");
  expect((await save({ action: "save", ...note, text: "Start with the outcome." })).ok).toBe(true);
  expect((await save({ action: "forget", ...store.readDb().memories![0] })).ok).toBe(true);
  await turn();
  expect(calls.at(-1)?.systemPrompt).not.toContain("Start with the outcome.");
  expect(store.readDb().dismissedSuggestions).toContain(decision.id);
});

it("rejects secret-like text, oversized notes and missing source messages", async () => {
  for (const entry of [
    { text: "client_secret=one-example" },
    { text: "a".repeat(1501) },
    { text: "Sample", sourceId: "missing" },
  ]) {
    expect((await save({ action: "save", ...entry })).status).toBe(400);
  }
});
