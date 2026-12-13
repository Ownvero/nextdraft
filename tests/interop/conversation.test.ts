import { expect, it } from "vitest";
import { conversationContext, isStrategyTurn } from "@/lib/conversation";
import type { ChatMessage } from "@/lib/types";

function message(content: string, sender: ChatMessage["sender"] = "user"): ChatMessage {
  return { id: "example", sender, content, createdAt: "2026-12-13" };
}

it("keeps long responses including late options and multiline formatting", () => {
  const plan = "First idea\n" + "x".repeat(4693) + "\nLast idea";
  const history = [message("early choice"), ...Array(18).fill(message("ok")), message(plan, "chief")];
  const result = conversationContext(history, "Creator");
  expect(result).toContain(plan);
  expect(result).toContain("early choice");
});

it("retains creator direction and recent corrections under pressure", () => {
  const result = conversationContext(
    [
      message("Aim at founders"),
      ...Array(10).fill(message("x".repeat(19000), "chief")),
      message("Latest correction"),
    ],
    "Creator",
  );
  expect(result).toContain("Aim at founders");
  expect(result).toContain("Latest correction");
  expect(result.length).toBeLessThan(32500);
});

it("detects content strategy follow-ups without treating every chat as strategy", () => {
  expect(isStrategyTurn("Plan my content strategy", [])).toBe(true);
  expect(isStrategyTurn("Expand option three", [message("Give me video ideas")])).toBe(true);
  expect(isStrategyTurn("Check my inbox", [])).toBe(false);
});
