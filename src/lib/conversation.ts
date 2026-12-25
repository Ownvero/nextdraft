import { estimateTokens, fitText } from "./context-budget";
import { relevance, terms } from "./relevance";
import type { AgentRole, ChatMessage, ThreadSummary } from "./types";

export const AGENT_NAMES: Record<AgentRole, string> = {
  chief: "Director",
  researcher: "Scout",
  scriptwriter: "Script",
  outreach: "Outreach",
  editor: "Cutter",
};

export interface Turn {
  role: "user" | "assistant";
  content: string;
}

export interface SelectedHistory {
  /** The latest messages, in order, exactly as they were said. */
  turns: Turn[];
  /** Older passages that bear on the current message, plus the conversation's summary. */
  earlier: string;
  /** Everything before those, quoted in `earlier` or not. */
  older: ChatMessage[];
  stats: { total: number; verbatim: number; recalled: number; omitted: number };
  summaryPoints: number;
}

/** Failures the app reported. They aren't part of the conversation, and models copy them. */
const isFailureNotice = (m: ChatMessage) => m.sender !== "user" && /^⚠️ Couldn't finish that turn/.test(m.content);

const SETTLED =
  /\b(?:let(?:['’]s| us) (?:go|stick|do|keep|drop)|we (?:decided|agreed|landed|settled|go with|['’]re going)|(?:so|ok(?:ay)?),? we|decision|decided|final answer|from now on|going forward|no longer|instead of|changed my mind|actually|i (?:tested|prefer|never|always|don['’]t want)|it (?:worked|didn['’]t work|flopped))\b/i;

/** Did the creator state something here that later turns should respect? */
export const settlesSomething = (text: string) => !text.trim().endsWith("?") && SETTLED.test(text);

const day = (m: ChatMessage) => m.createdAt.slice(0, 10);

function toTurn(m: ChatMessage, limit: number, query: string): Turn {
  const names = m.attachments?.files?.map((f) => f.name).join(", ");
  const { text } = fitText(m.content, limit, query);
  // Director speaks for itself. Anyone else is named, so findings keep their source.
  const speaker = m.sender === "user" || m.sender === "chief" ? "" : `[${AGENT_NAMES[m.sender]}] `;
  return {
    role: m.sender === "user" ? "user" : "assistant",
    content: speaker + text + (names ? ` (attached: ${names})` : ""),
  };
}

/**
 * Choose what the model sees of a conversation: the latest messages word for word,
 * then the older exchanges closest to what is being asked, then the summary.
 */
export function selectHistory(
  messages: ChatMessage[],
  options: { prompt: string; budget: number; creator: string; summary?: ThreadSummary },
): SelectedHistory {
  const { prompt, budget, creator, summary } = options;
  const history = messages.filter((m) => !isFailureNotice(m));
  const costs = history.map((m) => estimateTokens(m.content) + 8);
  const fitsWhole = costs.reduce((a, b) => a + b, 0) <= budget;

  // Leave a quarter for older material when not everything fits.
  let left = fitsWhole ? budget : Math.floor(budget * 0.7);
  const each = Math.floor(budget * 0.35);
  // "Why?" means nothing on its own, so a short message borrows the topic it follows.
  const userTurns = history.filter((m) => m.sender === "user");
  const query = terms(prompt).length >= 3
    ? prompt
    : [prompt, ...userTurns.slice(-2).map((m) => m.content.slice(0, 400))].join(" ");

  const turns: Turn[] = [];
  let from = history.length;
  while (from > 0 && left > 60) {
    const limit = fitsWhole ? Infinity : Math.min(each, left);
    const turn = toTurn(history[from - 1], limit, query);
    const cost = estimateTokens(turn.content) + 8;
    if (cost > left && turns.length) break;
    turns.unshift(turn);
    left -= cost;
    from--;
  }

  const older = history.slice(0, from);
  // A question and its answer are read together. Judge and quote them together too.
  const exchanges: { at: number; messages: ChatMessage[] }[] = [];
  older.forEach((m, at) => {
    if (m.sender === "user" || !exchanges.length) exchanges.push({ at, messages: [m] });
    else exchanges.at(-1)!.messages.push(m);
  });
  const scores = relevance(query, exchanges.map((e) => e.messages.map((m) => m.content).join("\n")))
    .map((score, i) => score * (exchanges[i].messages.some((m) => m.sender === "user" && settlesSomething(m.content)) ? 1.6 : 1));
  const best = Math.max(0, ...scores);
  let room = Math.floor(budget * 0.22);
  const chosen: { at: number; text: string }[] = [];
  const recalled = new Set<string>();
  for (const i of exchanges.map((_, i) => i).sort((a, b) => scores[b] - scores[a] || b - a)) {
    if (chosen.length >= 8 || best === 0 || scores[i] < best * 0.4) break;
    const text = exchanges[i].messages
      .map((m) => `[${day(m)}] ${m.sender === "user" ? creator : AGENT_NAMES[m.sender]}: ${fitText(m.content, 350, query).text}`)
      .join("\n");
    const cost = estimateTokens(text) + 4;
    if (cost > room) continue;
    room -= cost;
    chosen.push({ at: exchanges[i].at, text });
    exchanges[i].messages.forEach((m) => recalled.add(m.id));
  }
  // Spend what's left on the creator's own directions. They still apply when the message isn't about them.
  const own = older
    .map((m, at) => ({ m, at }))
    .filter(({ m }) => m.sender === "user" && !recalled.has(m.id) && m.content.trim().length > 12)
    .sort((a, b) => Number(settlesSomething(b.m.content)) - Number(settlesSomething(a.m.content)) || b.at - a.at);
  for (const { m, at } of own) {
    const text = `[${day(m)}] ${creator}: ${fitText(m.content, 120, query).text}`;
    const cost = estimateTokens(text) + 4;
    if (cost > room) continue;
    room -= cost;
    chosen.push({ at, text });
    recalled.add(m.id);
  }
  chosen.sort((a, b) => a.at - b.at);

  const points = older.length ? summary?.points ?? [] : [];
  const omitted = older.length - recalled.size;
  const parts: string[] = [];
  if (points.length) {
    parts.push(
      `## Settled earlier in this conversation (${summary!.written ? "a summary" : `${creator}'s own words`})\n` +
        points.map((p) => `- ${p.text}`).join("\n"),
    );
  }
  if (chosen.length) parts.push(`## Earlier messages that may bear on this one\n${chosen.map((c) => c.text).join("\n\n")}`);
  if (omitted) {
    parts.push(
      `${omitted} earlier message${omitted === 1 ? " is" : "s are"} not shown here. ` +
        `If the answer may be in them, say you can't see it and ask. Never reconstruct what was said.`,
    );
  }
  return {
    turns,
    earlier: parts.length
      ? `\n\n---\n# EARLIER IN THIS CONVERSATION\nThe latest messages come separately and take priority over anything here. ` +
        `A suggestion from an agent is not a decision unless ${creator} accepted it.\n\n${parts.join("\n\n")}`
      : "",
    older,
    stats: { total: history.length, verbatim: turns.length, recalled: recalled.size, omitted },
    summaryPoints: points.length,
  };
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

/** For every reply. Memory is only useful if the model is straight about where a claim comes from. */
export const honestyGuidance = `

# What you know and how you know it
Your notes, the project details and this conversation are below. Anything else is your own judgement, so say so when it matters.
When something isn't there, say you don't have it. Never invent a past conversation, a number, a result or a preference.
If two notes disagree, the newer one wins. What the creator says now beats every note.
You can't see chats in other apps, and signing in to Claude or ChatGPT doesn't show them to you.`;

export const strategyGuidance = `

# This is a conversation
Talk like a sharp, candid colleague who knows this channel, not like a dashboard.
- Answer what was asked first, with a position. Give the reason from their situation, not a general rule.
- Disagree when you disagree. Name the weak assumption and what would change your mind.
- Keep what they already decided. Don't bring back ideas they turned down.
- Separate evidence from guesswork. If a number would settle it, say which number.
- Ask one question when the answer would change your advice. Otherwise don't ask one.
- Match their length. Use prose. Use a list only when there are real alternatives to compare.
- Stay with thinking until they ask for something to be made. Don't offer to hand off, draft, render or route in every reply.`;
