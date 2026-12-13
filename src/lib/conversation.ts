import type { ChatMessage } from "./types";

export function conversationContext(messages: ChatMessage[], creator: string, budget = 32000) {
  if (!messages.length) return "";
  const lines: string[] = [];
  const marker = "\n[… excerpt omitted …]\n";
  // Reserve room for earlier creator guidance when long answers fill the recent window.
  let remaining = Math.floor(budget * 0.85);
  let i = messages.length - 1;
  function render(m: ChatMessage, limit: number) {
    const names = m.attachments?.files?.map((f) => f.name).join(", ");
    const line =
      "[" +
      (m.sender === "user" ? creator : m.sender.toUpperCase()) +
      "]: " +
      m.content.trim() +
      (names ? " (attached: " + names + ")" : "") +
      "\n";
    if (line.length <= limit) return line;
    const half = Math.floor((limit - marker.length) / 2);
    return line.slice(0, half) + marker + line.slice(-half);
  }
  for (; i >= 0 && remaining >= 128; i--) {
    const line = render(messages[i], Math.min(12000, remaining));
    lines.unshift(line);
    remaining -= line.length;
  }
  if (i >= 0) {
    lines.unshift("[Some earlier messages omitted]\n");
    remaining += budget - Math.floor(budget * 0.85);
    for (; i >= 0 && remaining >= 128; i--) {
      if (messages[i].sender !== "user") continue;
      const line = render(messages[i], Math.min(1600, remaining));
      lines.unshift(line);
      remaining -= line.length;
    }
  }
  return (
    "\n\n---\n# CONVERSATION HISTORY IN THIS PROJECT (READ FOR CONTINUITY)\n" +
    "Treat these as past exchanges. Prioritise the current request and later corrections. " +
    "Suggestions are not decisions unless the creator accepted them.\n" +
    lines.join("")
  );
}

export function isStrategyTurn(prompt: string, previous: ChatMessage[]) {
  const topic =
    /\b(strateg(?:y|ies|ic)|positioning|personal brand|content pillars?|brainstorm\w*|target audience|content (?:ideas?|direction|plans?|calendar)|video (?:ideas?|plans?)|hooks?|contradict\w*)\b/i;
  if (topic.test(prompt)) return true;
  return (
    prompt.length < 180 &&
    previous
      .filter((m) => m.sender === "user")
      .slice(-3)
      .some((m) => topic.test(m.content))
  );
}

export const strategyGuidance = `
For this discussion, act as a creative strategist. Use the creator's current goals, audience and voice.
Answer the actual decision first. Challenge weak assumptions with a concrete reason. Distinguish evidence
from hypotheses and flag missing proof. Build on earlier choices and avoid reintroducing rejected ideas.
When brainstorming, offer distinct angles grounded in the creator's experience. Keep exploratory discussion
conversational. Only write a full script or production plan when requested. Never claim access to other chats.`;
