import { relevance } from "./relevance";
import type { ProviderId } from "./types";

/** A deliberately cautious estimate. Real tokenizers differ, and running over is worse than leaving room. */
export function estimateTokens(text: string): number {
  let wide = 0;
  for (const char of text) if (char.codePointAt(0)! > 0x2e7f) wide++;
  return Math.ceil((text.length - wide) / 3.6 + wide * 1.2);
}

export interface ContextBudget {
  /** The most the model can hold, prompt and reply together. */
  window: number;
  /** The most NextDraft will send. Larger prompts cost more and answer worse. */
  prompt: number;
  /** The most room the conversation may take. */
  history: number;
  /** Space kept for the reply. */
  reply: number;
}

export function contextBudget(provider: ProviderId): ContextBudget {
  switch (provider) {
    // Included in a subscription, so more of the conversation can travel.
    case "claude-cli":
    case "codex-cli":
    case "antigravity-cli":
      return { window: 200_000, prompt: 60_000, history: 32_000, reply: 8_000 };
    // A local model gets exactly this window. See callOllama.
    case "ollama":
    case "demo":
      return { window: 16_384, prompt: 12_800, history: 7_000, reply: 3_000 };
    // Billed per token.
    default:
      return { window: 128_000, prompt: 32_000, history: 14_000, reply: 8_000 };
  }
}

/**
 * Fit a document into a budget. When it is too long, keep its start, its end and
 * the passages closest to the question, and mark every gap so nobody mistakes the
 * excerpt for the whole.
 */
export function fitText(text: string, budget: number, query = ""): { text: string; cut: boolean } {
  const whole = text.trim();
  if (estimateTokens(whole) <= budget) return { text: whole, cut: false };
  const parts = whole.split(/\n\s*\n|\n(?=[#[\-*]|\d+[.)])/).flatMap((part) =>
    part.length > 1200 ? part.match(/[\s\S]{1,1000}(?:\s|$)|[\s\S]{1,1000}/g) ?? [part] : [part]);
  const scores = relevance(query, parts);
  const order = parts.map((_, i) => i).sort((a, b) => {
    const rank = (i: number) => scores[i] + (i === 0 ? 1.5 : i === parts.length - 1 ? 0.75 : 0);
    return rank(b) - rank(a) || a - b;
  });
  const keep = new Set<number>();
  let left = budget - 30;
  // A match often points at its neighbour ("the line after the demo"), so bring that too.
  for (const i of order) {
    for (const j of scores[i] > 0 ? [i, i + 1, i - 1] : [i]) {
      if (j < 0 || j >= parts.length || keep.has(j)) continue;
      const cost = estimateTokens(parts[j]) + 6;
      if (cost > left) continue;
      keep.add(j);
      left -= cost;
    }
  }
  const out: string[] = [];
  let gap = false;
  for (let i = 0; i < parts.length; i++) {
    if (keep.has(i)) {
      out.push(parts[i].trim());
      gap = false;
    } else if (!gap) {
      out.push("[… part left out …]");
      gap = true;
    }
  }
  return { text: `(Excerpt: parts of this are left out. Say so if the answer may be in a missing part.)\n${out.join("\n\n")}`, cut: true };
}
