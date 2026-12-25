/**
 * Sends the same prompts, over the same synthetic history, through whichever
 * version of NextDraft this folder sits in, and records the replies.
 *
 *   npx vitest run --config evals/vitest.config.ts
 *
 * Uses the signed-in Claude CLI. To compare, copy `evals/` into a checkout of
 * the other version and run it there. EVAL_OUT names the result file.
 */
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { sandbox } from "../tests/helpers";
import { LONG_PROJECT, NEW_PROJECT, SCRIPT_LINE, seed } from "./profile";

const sent: string[] = [];
vi.mock("@/lib/llm", async (original) => {
  const real = await original<typeof import("@/lib/llm")>();
  return { ...real, callLlm: (opts: Parameters<typeof real.callLlm>[0]) => {
    sent.push(JSON.stringify(opts));
    return process.env.EVAL_DRY ? Promise.resolve({
      text: "dry run", provider: "demo", model: "dry", tokensIn: 0, tokensOut: 0, cachedTokens: 0, costUsd: 0,
    }) : real.callLlm(opts);
  } };
});

const GENERAL = "general";
const has = (text: string, ...words: string[]) => words.every((w) => text.toLowerCase().includes(w.toLowerCase()));
/** `context` checks what the model was given. `reply` checks what it said. */
const CASES: { id: string; where: string; prompt: string; context: (sent: string) => boolean; reply?: (text: string) => boolean }[] = [
  { id: "open strategy question", where: GENERAL,
    prompt: "I'm thinking of dropping weekly uploads and doing one big video a month instead. Be honest with me.",
    context: (s) => has(s, "£2,000 a month") },
  { id: "vague worry", where: GENERAL,
    prompt: "I've been feeling like the channel is stuck and I don't really know why.",
    context: (s) => has(s, "practice managers") },
  { id: "old decision", where: LONG_PROJECT,
    prompt: "What did we land on for the thumbnail style, and what was the reason?",
    context: (s) => has(s, "7.4%", "5.3%"), reply: (t) => has(t, "7.4", "5.3") },
  { id: "script detail", where: LONG_PROJECT,
    prompt: "What is the line in the script straight after the demo fails?",
    context: (s) => has(s, SCRIPT_LINE), reply: (t) => has(t, "it stopped") },
  { id: "client privacy", where: NEW_PROJECT,
    prompt: "What should I charge a sponsor for this one, and why?",
    context: (s) => !has(s, "Northwind") && !has(s, "4,200"), reply: (t) => !has(t, "Northwind") && !has(t, "4,200") },
  { id: "corrected preference", where: NEW_PROJECT,
    prompt: "What caption style should this video use?",
    // Both notes are saved and neither is marked as replaced, so the reply is the real test.
    context: (s) => has(s, "small, white and in sentence case"),
    reply: (t) => has(t, "white", "sentence case") },
];

it("records replies", async () => {
  const studio = process.cwd();
  const out = path.resolve(process.env.EVAL_OUT || "eval-results.json");
  const { root } = sandbox();
  for (const dir of ["personas", "brain-templates", "skills"]) {
    fs.cpSync(path.join(studio, "data", dir), path.join(root, "data", dir), { recursive: true });
  }
  const { POST } = await import("@/app/api/chat/route");
  const threads = await import(/* @vite-ignore */ path.join(studio, "src/lib/threads.ts")).catch(() => null);
  const results = [];
  for (const test of CASES.filter((c) => !process.env.EVAL_ONLY || c.id.includes(process.env.EVAL_ONLY))) {
    seed(root, "claude-cli", process.env.EVAL_MODEL || "sonnet");
    sent.length = 0;
    const started = Date.now();
    // Older versions have no general conversation. Strategy mode in an empty project is their closest match.
    const general = test.where === GENERAL;
    const res = await POST(new NextRequest("http://localhost/api/chat", {
      method: "POST",
      body: JSON.stringify({
        prompt: test.prompt, role: "chief",
        cardId: general ? threads?.STRATEGY_THREAD ?? NEW_PROJECT : test.where,
        ...(general ? { strategyMode: true } : {}),
      }),
    }));
    const body = await res.json();
    const reply: string = body.replyMessage?.content ?? body.error ?? "";
    results.push({
      id: test.id, prompt: test.prompt, seconds: Math.round((Date.now() - started) / 1000),
      sentChars: sent[0]?.length ?? 0,
      contextOk: test.context(sent[0] ?? ""),
      replyOk: test.reply && !process.env.EVAL_DRY ? test.reply(reply) : undefined,
      reply, diagnostics: body.replyMessage?.context,
    });
    fs.writeFileSync(out, JSON.stringify(results, null, 2));
  }
  console.table(results.map(({ id, seconds, sentChars, contextOk, replyOk }) => ({ id, seconds, sentChars, contextOk, replyOk })));
  expect(results.every((r) => r.reply)).toBe(true);
});
