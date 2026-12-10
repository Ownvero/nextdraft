import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AgentRole, ProviderId, SettingsConfig } from "./types";
import { getTodaySpendUsd, makeId, readDb, writeDb } from "./store";

const EXTENDED_PATH = [
  process.env.HOME ? `${process.env.HOME}/.local/bin` : "",
  process.env.HOME ? `${process.env.HOME}/.npm-global/bin` : "",
  "/opt/homebrew/bin",
  "/usr/local/bin",
  process.env.PATH || "",
]
  .filter(Boolean)
  .join(":");

function runCliProcess(
  bin: string,
  args: string[],
  timeoutMs = 120_000
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    // Run outside the repo with a minimal environment so CLI agents never see
    // data/db.json, .env files or server secrets by default.
    const agentCwd = path.join(os.tmpdir(), "nextdraft-agent");
    fs.mkdirSync(agentCwd, { recursive: true, mode: 0o700 });
    const child = spawn(bin, args, {
      cwd: agentCwd,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        PATH: EXTENDED_PATH,
        HOME: process.env.HOME ?? "",
        USER: process.env.USER ?? "",
        LANG: process.env.LANG ?? "en_US.UTF-8",
        TMPDIR: process.env.TMPDIR ?? os.tmpdir(),
        NODE_ENV: "production",
      } as NodeJS.ProcessEnv,
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill("SIGTERM");
        reject(new Error(`${bin} timed out after ${Math.round(timeoutMs / 1000)}s`));
      }
    }, timeoutMs);

    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf-8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf-8");
    });

    child.on("error", (err: NodeJS.ErrnoException) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });

    child.on("close", (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        if (code === 0) {
          resolve({ stdout, stderr });
        } else {
          const e = new Error(
            stderr.trim() || stdout.trim() || `${bin} exited with code ${code}`
          ) as Error & { stderr?: string };
          e.stderr = stderr;
          reject(e);
        }
      }
    });
  });
}

export interface LlmCallOptions {
  agent: AgentRole;
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  imagePaths?: string[];
}

export interface LlmCallResult {
  text: string;
  provider: ProviderId;
  model: string;
  tokensIn: number;
  tokensOut: number;
  cachedTokens: number;
  costUsd: number;
}

// Approximate USD per 1M tokens (input / output)
const MODEL_PRICING: Record<string, { inPerM: number; outPerM: number }> = {
  "claude-sonnet-4-20250514": { inPerM: 3.0, outPerM: 15.0 },
  "anthropic/claude-sonnet-4": { inPerM: 3.0, outPerM: 15.0 },
  "claude-3-5-haiku-latest": { inPerM: 0.8, outPerM: 4.0 },
  "anthropic/claude-3.5-haiku": { inPerM: 0.8, outPerM: 4.0 },
  "gpt-4o": { inPerM: 2.5, outPerM: 10.0 },
  "openai/gpt-4o": { inPerM: 2.5, outPerM: 10.0 },
  "gpt-4o-mini": { inPerM: 0.15, outPerM: 0.6 },
  "openai/gpt-4o-mini": { inPerM: 0.15, outPerM: 0.6 },
  "gemini-2.5-flash": { inPerM: 0.15, outPerM: 0.6 },
  "google/gemini-2.5-flash": { inPerM: 0.15, outPerM: 0.6 },
  "google/gemini-2.5-pro": { inPerM: 1.25, outPerM: 10.0 },
  "gemini-2.5-pro": { inPerM: 1.25, outPerM: 10.0 },
  "grok-3": { inPerM: 3.0, outPerM: 15.0 },
  "grok-3-mini": { inPerM: 0.3, outPerM: 0.5 },
  "grok-3-fast": { inPerM: 5.0, outPerM: 25.0 },
  "x-ai/grok-3": { inPerM: 3.0, outPerM: 15.0 },
  "x-ai/grok-3-mini": { inPerM: 0.3, outPerM: 0.5 },
  "deepseek/deepseek-chat-v3-0324": { inPerM: 0.27, outPerM: 1.1 },
};

function estimateCost(
  provider: ProviderId,
  model: string,
  tokensIn: number,
  tokensOut: number,
  cachedTokens: number
): number {
  if (
    provider === "demo" ||
    provider === "ollama" ||
    provider === "claude-cli" ||
    provider === "codex-cli" ||
    provider === "antigravity-cli"
  ) {
    return 0;
  }
  const pricing = MODEL_PRICING[model] ?? { inPerM: 1.0, outPerM: 3.0 };
  const uncachedIn = Math.max(0, tokensIn - cachedTokens);
  const inputCost = (uncachedIn / 1_000_000) * pricing.inPerM;
  const cachedCost = (cachedTokens / 1_000_000) * (pricing.inPerM * 0.1);
  const outputCost = (tokensOut / 1_000_000) * pricing.outPerM;
  return Number((inputCost + cachedCost + outputCost).toFixed(6));
}

function resolveApiKey(
  provider: ProviderId,
  settings: SettingsConfig
): string {
  switch (provider) {
    case "openrouter":
      return settings.apiKeys.openrouter || process.env.OPENROUTER_API_KEY || "";
    case "grok":
      return settings.apiKeys.grok || process.env.XAI_API_KEY || "";
    case "anthropic":
      return settings.apiKeys.anthropic || process.env.ANTHROPIC_API_KEY || "";
    case "openai":
      return settings.apiKeys.openai || process.env.OPENAI_API_KEY || "";
    case "gemini":
      return settings.apiKeys.gemini || process.env.GEMINI_API_KEY || "";
    default:
      return "";
  }
}

export async function callLlm(opts: LlmCallOptions): Promise<LlmCallResult> {
  const db = readDb();
  const { settings } = db;
  const roleConfig = settings.roleModels[opts.agent];
  const provider = roleConfig.provider;
  const model = roleConfig.model;
  const maxTokens = opts.maxTokens ?? 1200;

  // Enforce daily budget cap for paid providers
  const isFreeOrSubscription =
    provider === "demo" ||
    provider === "ollama" ||
    provider === "claude-cli" ||
    provider === "codex-cli" ||
    provider === "antigravity-cli";

  if (!isFreeOrSubscription) {
    const todaySpend = getTodaySpendUsd(db.costLogs);
    if (todaySpend >= settings.dailyBudgetUsd) {
      throw new Error(
        `Daily budget cap reached ($${todaySpend.toFixed(2)} / $${settings.dailyBudgetUsd.toFixed(2)}). Increase your cap in Settings to continue.`
      );
    }
  }

  let result: LlmCallResult;

  if (provider === "demo") {
    result = runDemoFallback(opts.agent, opts.userPrompt);
  } else if (provider === "claude-cli") {
    result = await callClaudeCli(
      model,
      opts.systemPrompt,
      opts.userPrompt,
      opts.imagePaths
    );
  } else if (provider === "codex-cli") {
    result = await callCodexCli(
      model,
      opts.systemPrompt,
      opts.userPrompt,
      opts.imagePaths
    );
  } else if (provider === "antigravity-cli") {
    result = await callAntigravityCli(
      model,
      opts.systemPrompt,
      opts.userPrompt,
      opts.imagePaths
    );
  } else if (provider === "ollama") {
    result = await callOllama(
      settings.ollamaBaseUrl || "http://localhost:11434",
      model,
      opts.systemPrompt,
      opts.userPrompt
    );
  } else {
    const apiKey = resolveApiKey(provider, settings);
    if (!apiKey) {
      result = {
        ...runDemoFallback(opts.agent, opts.userPrompt),
        text:
          `*(No ${provider.toUpperCase()} API key found yet - showing Demo Mode preview. Add your key in **Settings** to go live.)*\n\n` +
          runDemoFallback(opts.agent, opts.userPrompt).text,
      };
    } else if (provider === "anthropic") {
      result = await callAnthropic(
        apiKey,
        model,
        opts.systemPrompt,
        opts.userPrompt,
        maxTokens,
        settings.promptCachingEnabled
      );
    } else if (provider === "gemini") {
      result = await callGemini(
        apiKey,
        model,
        opts.systemPrompt,
        opts.userPrompt,
        maxTokens
      );
    } else {
      const baseUrl =
        provider === "openrouter"
          ? "https://openrouter.ai/api/v1/chat/completions"
          : provider === "grok"
          ? "https://api.x.ai/v1/chat/completions"
          : "https://api.openai.com/v1/chat/completions";
      result = await callOpenAiCompatible(
        provider,
        baseUrl,
        apiKey,
        model,
        opts.systemPrompt,
        opts.userPrompt,
        maxTokens
      );
    }
  }

  // Log cost to local store
  const freshDb = readDb();
  freshDb.costLogs.push({
    id: makeId("cost"),
    agent: opts.agent,
    provider: result.provider,
    model: result.model,
    tokensIn: result.tokensIn,
    tokensOut: result.tokensOut,
    cachedTokens: result.cachedTokens,
    costUsd: result.costUsd,
    createdAt: new Date().toISOString(),
  });
  writeDb(freshDb);

  return result;
}

async function callAnthropic(
  apiKey: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  maxTokens: number,
  caching: boolean
): Promise<LlmCallResult> {
  const systemBlock = caching
    ? [
        {
          type: "text",
          text: systemPrompt,
          cache_control: { type: "ephemeral" },
        },
      ]
    : systemPrompt;

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      system: systemBlock,
      messages: [{ role: "user", content: userPrompt }],
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Anthropic API error (${res.status}): ${err}`);
  }

  const data = await res.json();
  const text = data.content?.[0]?.text ?? "";
  const tokensIn = data.usage?.input_tokens ?? 0;
  const tokensOut = data.usage?.output_tokens ?? 0;
  const cachedTokens = data.usage?.cache_read_input_tokens ?? 0;

  return {
    text,
    provider: "anthropic",
    model,
    tokensIn,
    tokensOut,
    cachedTokens,
    costUsd: estimateCost("anthropic", model, tokensIn, tokensOut, cachedTokens),
  };
}

async function callOpenAiCompatible(
  provider: "openai" | "openrouter" | "grok",
  url: string,
  apiKey: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  maxTokens: number
): Promise<LlmCallResult> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`,
  };
  if (provider === "openrouter") {
    headers["HTTP-Referer"] = "http://localhost:3000";
    headers["X-Title"] = "Nextdraft";
  }

  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`${provider} API error (${res.status}): ${err}`);
  }

  const data = await res.json();
  const text = data.choices?.[0]?.message?.content ?? "";
  const tokensIn = data.usage?.prompt_tokens ?? 0;
  const tokensOut = data.usage?.completion_tokens ?? 0;
  const cachedTokens = data.usage?.prompt_tokens_details?.cached_tokens ?? 0;

  return {
    text,
    provider,
    model,
    tokensIn,
    tokensOut,
    cachedTokens,
    costUsd: estimateCost(provider, model, tokensIn, tokensOut, cachedTokens),
  };
}

async function callGemini(
  apiKey: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  maxTokens: number
): Promise<LlmCallResult> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      generationConfig: { maxOutputTokens: maxTokens },
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Gemini API error (${res.status}): ${err}`);
  }

  const data = await res.json();
  const text =
    data.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text).join("") ?? "";
  const tokensIn = data.usageMetadata?.promptTokenCount ?? 0;
  const tokensOut = data.usageMetadata?.candidatesTokenCount ?? 0;
  const cachedTokens = data.usageMetadata?.cachedContentTokenCount ?? 0;

  return {
    text,
    provider: "gemini",
    model,
    tokensIn,
    tokensOut,
    cachedTokens,
    costUsd: estimateCost("gemini", model, tokensIn, tokensOut, cachedTokens),
  };
}

async function callOllama(
  baseUrl: string,
  model: string,
  systemPrompt: string,
  userPrompt: string
): Promise<LlmCallResult> {
  const res = await fetch(`${baseUrl.replace(/\/$/, "")}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      stream: false,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Ollama error (${res.status}): ${err}`);
  }

  const data = await res.json();
  return {
    text: data.message?.content ?? "",
    provider: "ollama",
    model,
    tokensIn: data.prompt_eval_count ?? 0,
    tokensOut: data.eval_count ?? 0,
    cachedTokens: 0,
    costUsd: 0,
  };
}

async function callClaudeCli(
  model: string,
  systemPrompt: string,
  userPrompt: string,
  imagePaths?: string[]
): Promise<LlmCallResult> {
  const validImages = (imagePaths || []).filter((p) => fs.existsSync(p));
  const augmentedPrompt =
    validImages.length > 0
      ? `${userPrompt}\n\n[Visual Storyboards ready on disk - use your Read tool to inspect these images before answering:\n${validImages
          .map((p) => `- ${p}`)
          .join("\n")}]`
      : userPrompt;

  const args = [
    "-p",
    augmentedPrompt,
    "--append-system-prompt",
    `${systemPrompt}\n\n[SPEED & TOOL BUDGET]: Be decisive and fast. Use at most 2 tool calls total (e.g. 1 WebSearch or 1 inspect_video.py + Read), then immediately write your complete response. Never loop through many searches or pages.`,
    "--output-format",
    "text",
    "--allowedTools",
    // Read is limited to Brand Brain, personas, skills, media and temp
    // storyboards: never data/db.json (credentials) or the rest of the disk.
    [
      "WebSearch",
      "WebFetch",
      "Bash(yt-dlp:*)",
      "Bash(python3 *inspect_video.py*)",
      `Read(/${path.join(process.cwd(), "data", "brain")}/**)`,
      `Read(/${path.join(process.cwd(), "data", "personas")}/**)`,
      `Read(/${path.join(process.cwd(), "data", "skills")}/**)`,
      `Read(/${path.join(process.cwd(), "data", "media")}/**)`,
      `Read(/${os.tmpdir()}/**)`,
      `Read(/${fs.realpathSync(os.tmpdir())}/**)`,
    ].join(","),
  ];
  const validClaudeModel =
    model === "sonnet" ||
    model === "opus" ||
    model === "haiku" ||
    model.startsWith("claude-");
  if (validClaudeModel) {
    args.push("--model", model);
  }

  try {
    const { stdout } = await runCliProcess("claude", args, 240_000);
    return {
      text: stdout.trim(),
      provider: "claude-cli",
      model: validClaudeModel ? model : "claude-pro",
      tokensIn: 0,
      tokensOut: 0,
      cachedTokens: 0,
      costUsd: 0,
    };
  } catch (err) {
    const e = err as { code?: string; stderr?: string; message?: string };
    if (e.code === "ENOENT") {
      throw new Error(
        "Claude Code CLI ('claude') is not installed yet. Run: curl -fsSL https://claude.ai/install.sh | bash && claude"
      );
    }
    throw new Error(
      `Claude CLI error: ${e.stderr?.trim() || e.message || "Make sure you ran 'claude' in Terminal to log in with Claude Pro."}`
    );
  }
}

async function callCodexCli(
  model: string,
  systemPrompt: string,
  userPrompt: string,
  imagePaths?: string[]
): Promise<LlmCallResult> {
  const combined = `${systemPrompt}\n\n---\nUser request:\n${userPrompt}`;
  const outFile = path.join(os.tmpdir(), `creator-hq-codex-${Date.now()}.txt`);
  const args = [
    "exec",
    "--skip-git-repo-check",
    "-c",
    'model_reasoning_effort="low"',
    "-c",
    'web_search="live"',
    "-o",
    outFile,
  ];
  for (const img of (imagePaths || []).filter((p) => fs.existsSync(p))) {
    args.push("-i", img);
  }

  const validCodexModel =
    Boolean(model) &&
    model !== "default" &&
    !model.includes("demo") &&
    !model.includes("gemini") &&
    !model.includes("claude");
  if (validCodexModel) {
    args.push("-m", model);
  }
  args.push(combined);

  try {
    const { stdout } = await runCliProcess("codex", args, 120_000);
    let text = "";
    if (fs.existsSync(outFile)) {
      text = fs.readFileSync(outFile, "utf-8").trim();
      try {
        fs.unlinkSync(outFile);
      } catch {}
    }
    if (!text) text = stdout.trim();
    return {
      text,
      provider: "codex-cli",
      model: validCodexModel ? model : "chatgpt-plus",
      tokensIn: 0,
      tokensOut: 0,
      cachedTokens: 0,
      costUsd: 0,
    };
  } catch (err) {
    if (fs.existsSync(outFile)) {
      try {
        fs.unlinkSync(outFile);
      } catch {}
    }
    const e = err as { code?: string; stderr?: string; message?: string };
    if (e.code === "ENOENT") {
      throw new Error(
        "OpenAI Codex CLI ('codex') is not installed yet. Run: sudo npm install -g @openai/codex && codex"
      );
    }
    throw new Error(
      `Codex CLI error: ${e.stderr?.trim() || e.message || "Make sure you ran 'codex' in Terminal to log in with ChatGPT Plus."}`
    );
  }
}

async function callAntigravityCli(
  model: string,
  systemPrompt: string,
  userPrompt: string,
  imagePaths?: string[]
): Promise<LlmCallResult> {
  const validImages = (imagePaths || []).filter((p) => fs.existsSync(p));
  const imageNote =
    validImages.length > 0
      ? `\n\n[Visual Storyboards ready on disk - inspect these images before answering:\n${validImages
          .map((p) => `- ${p}`)
          .join("\n")}]`
      : "";
  const combined = `${systemPrompt}\n\n---\nUser request:\n${userPrompt}${imageNote}`;
  const args = ["-p", combined];

  const validModel =
    Boolean(model) && model !== "default" && !model.includes("demo");
  if (validModel) {
    args.push("--model", model);
  }

  try {
    const { stdout } = await runCliProcess("agy", args, 240_000);
    return {
      text: stdout.trim(),
      provider: "antigravity-cli",
      model: validModel ? model : "antigravity",
      tokensIn: 0,
      tokensOut: 0,
      cachedTokens: 0,
      costUsd: 0,
    };
  } catch (err) {
    const e = err as { code?: string; stderr?: string; message?: string };
    if (e.code === "ENOENT") {
      throw new Error(
        "Google Antigravity CLI ('agy') is not installed yet. Run: curl -fsSL https://antigravity.google/cli/install.sh | bash && agy"
      );
    }
    throw new Error(
      `Antigravity CLI error: ${e.stderr?.trim() || e.message || "Make sure you ran 'agy' in Terminal to sign in."}`
    );
  }
}

function runDemoFallback(agent: AgentRole, userPrompt: string): LlmCallResult {
  const topic = userPrompt.slice(0, 80).trim();
  const replies: Record<AgentRole, string> = {
    chief: `Routed your request ("${topic}") to the right specialist based on your Brand Brain.`,
    researcher: `### Research Brief: "${topic}"\n\n1. **Contrarian Angle:** *"Stop using 10 AI apps, run 1 local team on your Mac."* High save rate because viewers want simplicity.\n2. **Proof-First Angle:** Show the finished output in the first 2 seconds, then rewind and show the exact workflow.\n3. **Cost-Breakdown Angle:** Compare \$180/mo SaaS subscriptions vs. \$8/mo local API routing.\n\n**Top Hook Options:**\n- "Most creators use AI completely backwards."\n- "I built a 5-person AI agency on my Mac for \$0.10 a day."\n\n*Added a new Idea card to your Content Pipeline.*`,
    scriptwriter: `### 60-Second Script: "${topic}"\n\n**[0:00 - VISUAL: Screen recording of dashboard running live]**\nMost people use AI completely backwards, they open 6 tabs and copy-paste prompts all day.\n\n**[0:06 - VISUAL: Punch-in talking head]**\nHere's the real play: I put one Head of Agents on my Mac that delegates to specialists.\n\n**[0:15 - VISUAL: Highlighting Research → Script → Outreach tabs]**\nOne fast model handles research. Claude writes the scripts using my exact Brand Brain. And my outreach agent queues sponsor pitches for one-click approval.\n\n**[0:38 - VISUAL: Live cost tracker showing pennies]**\nBecause the heavy lifting runs locally, my total cost is pennies a day.\n\n**[0:48 - CTA]**\nComment **"SYSTEM"** if you want me to break down the exact build.\n\n**YouTube Short / Reel Title:** I Replaced My Creator Stack With a Local AI Team\n*Staged this script in your Content Pipeline.*`,
    outreach: `### Sponsor Pitch Staged\n\n**Target Brand:** Extracted from your request ("${topic}")\n**Subject:** Video concept: featuring you in my local AI creator series\n\n**Email Draft (92 words):**\n> Hey team,\n>\n> I create practical AI workflow breakdowns for creators across YouTube, IG Reels, and TikTok.\n>\n> Next week I'm filming an episode on how solo creators can automate research, scripting, and rough cuts from one local dashboard, and your product fits naturally as a core step in the demo.\n>\n> Open to a dedicated 60-second integration + cross-platform short-form bundle?\n>\n> Best,\n> Creator\n\n*Saved as a **Draft** in your Outreach Inbox for your approval.*`,
    editor: `### Edit & Rough-Cut Plan\n\n1. **Silence & Retake Pass:** Trim pauses >0.25s using FFmpeg / Whisper word timestamps.\n2. **Pacing:** Add a subtle 108% punch-in zoom every 5–6 seconds on key phrases.\n3. **Captions:** Centered lower-third, bold sans-serif, highlight numbers and action verbs in indigo.\n4. **Stage 2 Ready:** Drop your raw file path into the card's Footage slot to trigger automated cutting.`,
  };

  return {
    text: replies[agent],
    provider: "demo",
    model: "demo-mode",
    tokensIn: 0,
    tokensOut: 0,
    cachedTokens: 0,
    costUsd: 0,
  };
}
