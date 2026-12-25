import { expect, it } from "vitest";
import { estimateTokens, fitText } from "@/lib/context-budget";
import { isStrategyTurn, selectHistory } from "@/lib/conversation";
import type { ChatMessage } from "@/lib/types";

let next = 0;
function message(content: string, sender: ChatMessage["sender"] = "user"): ChatMessage {
  return { id: `m${next++}`, sender, content, createdAt: "2026-12-13T10:00:00Z" };
}
const select = (messages: ChatMessage[], prompt: string, budget: number) => {
  const result = selectHistory(messages, { prompt, budget, creator: "Creator" });
  const text = [result.earlier, ...result.turns.map((t) => t.content)].join("\n");
  return { ...result, text };
};

it("keeps long responses including late options and multiline formatting", () => {
  const plan = "First idea\n" + "x".repeat(4693) + "\nLast idea";
  const history = [message("early choice"), ...Array.from({ length: 18 }, () => message("ok")), message(plan, "chief")];
  const result = select(history, "Which one?", 14_000);
  expect(result.text).toContain(plan);
  expect(result.text).toContain("early choice");
  expect(result.stats.omitted).toBe(0);
});

it("retains creator direction and recent corrections under pressure", () => {
  const result = select(
    [
      message("Aim at founders"),
      ...Array.from({ length: 10 }, () => message("x".repeat(19000), "chief")),
      message("Latest correction"),
    ],
    "Go on",
    9_000,
  );
  expect(result.text).toContain("Aim at founders");
  expect(result.text).toContain("Latest correction");
  expect(estimateTokens(result.text)).toBeLessThan(9_600);
  expect(result.text).toMatch(/not shown here/);
});

it("brings back the old exchange a question is about, and says what it left out", () => {
  const history = [
    message("Let's go with the red thumbnail. It got 9.1% click-through."),
    message("Good call, red it is.", "chief"),
    ...Array.from({ length: 200 }, (_, i) => message(`Filler about topic ${i} ${"lorem ipsum ".repeat(20)}`, i % 2 ? "chief" : "user")),
  ];
  const result = select(history, "What did we decide about the thumbnail?", 3_000);
  expect(result.earlier).toContain("9.1%");
  expect(result.turns.map((t) => t.content).join()).not.toContain("9.1%");
  expect(result.stats.omitted).toBeGreaterThan(50);
  expect(result.stats.verbatim + result.stats.recalled + result.stats.omitted).toBe(result.stats.total);
});

it("leaves the app's own error notices out", () => {
  const result = select([message("Hello"), message("⚠️ Couldn't finish that turn: timeout", "chief"), message("Again")], "Hi", 5_000);
  expect(result.text).not.toContain("timeout");
});

it("marks an excerpt and keeps the passage asked about", () => {
  const script = Array.from({ length: 80 }, (_, i) => `Beat ${i}\n${i === 61 ? "The drill bit snaps in half." : "Ordinary line. ".repeat(12)}`).join("\n\n");
  const result = fitText(script, 600, "what happens when the drill bit snaps");
  expect(result.cut).toBe(true);
  expect(result.text).toContain("snaps in half");
  expect(result.text).toContain("part left out");
  expect(estimateTokens(result.text)).toBeLessThan(700);
});

it("detects content strategy follow-ups without treating every chat as strategy", () => {
  expect(isStrategyTurn("Plan my content strategy", [])).toBe(true);
  expect(isStrategyTurn("Expand option three", [message("Give me video ideas")])).toBe(true);
  expect(isStrategyTurn("Check my inbox", [])).toBe(false);
});
