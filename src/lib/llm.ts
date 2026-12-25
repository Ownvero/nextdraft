import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AgentRole, ProviderId, SettingsConfig } from "./types";
import { createSecretScrubber } from "./redact";
import { signalProcessGroup, stopProcessGroup } from "./cli-process-group";
import { childEnv, execTool, spawnTool, TOOL_DIRS } from "./platform";
import { contextBudget, estimateTokens } from "./context-budget";
import type { Turn } from "./conversation";
import { getTodaySpendUsd, makeId, readDb, writeDb } from "./store";


async function runCliProcess(
  bin: string,
  args: string[] | ((workDir: string) => string[]),
  timeoutMs: number,
  resultFile?: string,
  /** Text for the CLI's stdin, read after `args` has run. */
  getInput?: () => string | undefined,
): Promise<{ stdout: string }> {
  const workDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "nextdraft-agent-")));
  const cleanup = () => fs.rmSync(workDir, { force: true, recursive: true });
  let cliArgs: string[];
  try {
    cliArgs = typeof args === "function" ? args(workDir) : args;
  } catch (err) {
    cleanup();
    throw err;
  }

  const input = getInput?.();
  return new Promise((resolve, reject) => {
    let child: ReturnType<typeof spawnTool>;
    try {
      child = spawnTool(bin, cliArgs, {
        cwd: workDir,
        // CLI diagnostics can contain opaque subscription credentials.
        stdio: [input === undefined ? "ignore" : "pipe", "pipe", "ignore"],
        detached: process.platform !== "win32",
        env: childEnv({ TMPDIR: workDir, NODE_ENV: "production" }),
      });
    } catch (err) {
      cleanup();
      reject(err);
      return;
    }

    if (input !== undefined) {
      // A CLI that exits early closes the pipe; its exit code reports why.
      child.stdin!.on("error", () => {});
      child.stdin!.end(input);
    }

    let stdout = "";
    const timer = setTimeout(() => {
      stopProcessGroup(child);
      reject(new Error(`${bin} timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    timer.unref();

    child.stdout!.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf-8");
      if (stdout.length > 2 * 1024 * 1024) {
        stopProcessGroup(child);
        reject(new Error(`${bin} returned an oversized response`));
      }
    });

    child.once("error", reject);
    child.once("close", (code, signal) => {
      clearTimeout(timer);
      try {
        signalProcessGroup(child, "SIGKILL");
        if (code !== 0) {
          reject(new Error(signal ? `${bin} stopped (${signal})` : `${bin} exited with code ${code}`));
          return;
        }
        if (resultFile) {
          const file = path.join(workDir, resultFile);
          const stat = fs.lstatSync(file, { throwIfNoEntry: false });
          if (stat?.isFile() && stat.nlink === 1 && stat.size <= 2 * 1024 * 1024) {
            stdout = fs.readFileSync(file, "utf-8") || stdout;
          }
        }
        resolve({ stdout });
      } catch (err) {
        reject(err);
      } finally {
        cleanup();
      }
    });
  });
}

export interface LlmCallOptions {
  agent: AgentRole;
  systemPrompt: string;
  userPrompt: string;
  strategy?: boolean;
  /** Earlier turns of the conversation, oldest first. */
  history?: Turn[];
  /** The leading part of systemPrompt that stays the same between turns, so a provider can cache it. */
  stableSystem?: string;
  maxTokens?: number;
  imagePaths?: string[];
  /** Text of attached documents. Too long for a command line, so CLIs get it another way. */
  documents?: string;
  /** Attached files can come from anyone, so this turn may not open web pages. */
  hasAttachedFiles?: boolean;
}

export interface LlmCallResult {
  text: string;
  provider: ProviderId;
  model: string;
  tokensIn: number;
  tokensOut: number;
  cachedTokens: number;
  costUsd: number;
  /** The exact model that replied, when the provider says. */
  answeredBy?: string;
  effort?: string;
  /** The reply hit its length limit. */
  stoppedEarly?: boolean;
}

type Effort = "low" | "medium" | "high";

// Anthropic no longer serves these. A saved setting keeps working on the current model of the same family.
const RETIRED_MODELS: Record<string, string> = {
  "claude-sonnet-4-20250514": "claude-sonnet-5-6",
  "claude-3-5-haiku-latest": "claude-haiku-5-5",
  "claude-3-5-haiku-20241022": "claude-haiku-5-5",
};

// Approximate USD per 1M tokens (input / output)
const MODEL_PRICING: Record<string, { inPerM: number; outPerM: number }> = {
  "claude-opus-5-6": { inPerM: 4.0, outPerM: 20.0 },
  "claude-sonnet-5-6": { inPerM: 2.0, outPerM: 10.0 },
  // The rate for prompts over 100K tokens is higher. NextDraft never sends that much.
  "claude-haiku-5-5": { inPerM: 0.1, outPerM: 0.5 },
  "anthropic/claude-sonnet-4": { inPerM: 3.0, outPerM: 15.0 },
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
  const maxTokens = opts.maxTokens ?? contextBudget(provider).reply;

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

  const scrub = createSecretScrubber(settings);
  let result: LlmCallResult;
  try {
    result = await callProvider(opts, settings, provider, model, maxTokens);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Provider request failed";
    throw new Error(scrub(message));
  }
  result = {
    ...result,
    text: scrub(result.text),
    model: scrub(result.model),
    ...(result.answeredBy ? { answeredBy: scrub(result.answeredBy) } : {}),
  };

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

async function callProvider(
  opts: LlmCallOptions,
  settings: SettingsConfig,
  provider: ProviderId,
  model: string,
  maxTokens: number
): Promise<LlmCallResult> {
  if (provider === "demo") {
    return runDemoFallback(opts.agent, opts.userPrompt);
  }
  if (provider === "claude-cli") {
    return callClaudeCli(
      model,
      opts.systemPrompt,
      withTranscript(opts),
      opts.imagePaths,
      opts.documents,
      opts.hasAttachedFiles,
      opts.history ? (opts.strategy ? "high" : "medium") : undefined
    );
  }
  if (provider === "codex-cli") {
    return callCodexCli(
      model,
      opts.systemPrompt,
      withTranscript(opts),
      opts.imagePaths,
      opts.documents,
      opts.hasAttachedFiles,
      opts.strategy ? "high" : opts.history ? "medium" : "low"
    );
  }
  if (provider === "antigravity-cli") {
    return callAntigravityCli(
      model,
      opts.systemPrompt,
      withTranscript(opts),
      opts.imagePaths,
      opts.documents
    );
  }
  const userPrompt = opts.documents ? `${opts.userPrompt}\n\n${opts.documents}` : opts.userPrompt;
  const turns = alternate([...(opts.history ?? []), { role: "user", content: userPrompt }]);
  if (provider === "ollama") {
    return callOllama(
      settings.ollamaBaseUrl || "http://localhost:11434",
      model,
      opts.systemPrompt,
      turns,
      opts.history || opts.documents ? maxTokens : undefined
    );
  }

  const apiKey = resolveApiKey(provider, settings);
  if (!apiKey) {
    const preview = runDemoFallback(opts.agent, opts.userPrompt);
    return {
      ...preview,
      text:
        `*(No ${provider.toUpperCase()} API key found yet - showing Demo Mode preview. Add your key in **Settings** to go live.)*\n\n` +
        preview.text,
    };
  }
  if (provider === "anthropic") {
    return callAnthropic(
      apiKey,
      RETIRED_MODELS[model] ?? model,
      opts.systemPrompt,
      turns,
      maxTokens,
      settings.promptCachingEnabled ? opts.stableSystem ?? opts.systemPrompt : undefined,
      opts.strategy ? "high" : opts.history ? "medium" : "low"
    );
  }
  if (provider === "gemini") {
    return callGemini(
      apiKey,
      model,
      opts.systemPrompt,
      turns,
      maxTokens
    );
  }
  const baseUrl =
    provider === "openrouter"
      ? "https://openrouter.ai/api/v1/chat/completions"
      : provider === "grok"
      ? "https://api.x.ai/v1/chat/completions"
      : "https://api.openai.com/v1/chat/completions";
  return callOpenAiCompatible(
    provider,
    baseUrl,
    apiKey,
    model,
    opts.systemPrompt,
    turns,
    maxTokens
  );
}

/** Providers expect the user to speak first and the two sides to take turns. */
function alternate(turns: Turn[]): Turn[] {
  const out: Turn[] = [];
  for (const turn of turns) {
    if (!turn.content.trim()) continue;
    const last = out.at(-1);
    if (last?.role === turn.role) last.content += `\n\n${turn.content}`;
    else if (!last && turn.role === "assistant") out.push({ role: "user", content: "(The conversation starts here.)" }, { ...turn });
    else out.push({ ...turn });
  }
  return out;
}

/** The CLIs take one message, so the conversation travels inside it. */
function withTranscript(opts: LlmCallOptions): string {
  if (!opts.history?.length) return opts.userPrompt;
  const said = opts.history
    .map((turn) => `${turn.role === "user" ? "Creator" : "You"}: ${turn.content}`)
    .join("\n\n")
    .replace(/<(\/?)conversation_so_far/gi, "<$1 conversation_so_far");
  return `<conversation_so_far>\n${said}\n</conversation_so_far>\n\nThe creator now says:\n${opts.userPrompt}`;
}

async function callAnthropic(
  apiKey: string,
  model: string,
  systemPrompt: string,
  turns: Turn[],
  maxTokens: number,
  /** The part of the system prompt to cache, or undefined when caching is off. */
  cached: string | undefined,
  effort: Effort
): Promise<LlmCallResult> {
  const cacheable = cached && systemPrompt.startsWith(cached) ? cached : undefined;
  const rest = cacheable ? systemPrompt.slice(cacheable.length) : systemPrompt;
  const system = cacheable
    ? [
        { type: "text", text: cacheable, cache_control: { type: "ephemeral" } },
        ...(rest.trim() ? [{ type: "text", text: rest }] : []),
      ]
    : systemPrompt;
  // These models think before they answer, and thinking counts towards max_tokens.
  const thinks = /^claude-(?:opus-(?:4-[678]|5)|sonnet-(?:4-6|5)|haiku-5|fable-|mythos-)/.test(model);

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: thinks ? maxTokens + 8000 : maxTokens,
      ...(thinks ? { output_config: { effort } } : {}),
      system,
      messages: turns,
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Anthropic API error (${res.status}): ${err}`);
  }

  const data = await res.json();
  const text = ((data.content ?? []) as { type?: string; text?: string }[])
    .filter((block) => typeof block.text === "string" && (!block.type || block.type === "text"))
    .map((block) => block.text)
    .join("");
  if (!text && data.stop_reason === "refusal") throw new Error("Claude declined to answer this message.");
  // Anthropic reports cached tokens separately from input_tokens.
  const cachedTokens = data.usage?.cache_read_input_tokens ?? 0;
  const tokensIn = (data.usage?.input_tokens ?? 0) + cachedTokens + (data.usage?.cache_creation_input_tokens ?? 0);
  const tokensOut = data.usage?.output_tokens ?? 0;

  return {
    text,
    provider: "anthropic",
    model,
    tokensIn,
    tokensOut,
    cachedTokens,
    costUsd: estimateCost("anthropic", model, tokensIn, tokensOut, cachedTokens),
    answeredBy: data.model,
    ...(thinks ? { effort } : {}),
    stoppedEarly: data.stop_reason === "max_tokens",
  };
}

async function callOpenAiCompatible(
  provider: "openai" | "openrouter" | "grok",
  url: string,
  apiKey: string,
  model: string,
  systemPrompt: string,
  turns: Turn[],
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
      messages: [{ role: "system", content: systemPrompt }, ...turns],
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
    answeredBy: data.model,
    stoppedEarly: data.choices?.[0]?.finish_reason === "length",
  };
}

async function callGemini(
  apiKey: string,
  model: string,
  systemPrompt: string,
  turns: Turn[],
  maxTokens: number
): Promise<LlmCallResult> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: turns.map((turn) => ({
        role: turn.role === "user" ? "user" : "model",
        parts: [{ text: turn.content }],
      })),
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
    answeredBy: data.modelVersion,
    stoppedEarly: data.candidates?.[0]?.finishReason === "MAX_TOKENS",
  };
}

async function callOllama(
  baseUrl: string,
  model: string,
  systemPrompt: string,
  turns: Turn[],
  /** Set for conversations, which need a window sized to fit. */
  replyRoom?: number
): Promise<LlmCallResult> {
  // Ollama silently drops the start of a prompt that outgrows its window, and that is where the instructions are.
  const needed = estimateTokens(systemPrompt) + turns.reduce((sum, t) => sum + estimateTokens(t.content) + 8, 0) + (replyRoom ?? 0);
  const window = needed <= 8192 ? 8192 : contextBudget("ollama").window;
  const res = await fetch(`${baseUrl.replace(/\/$/, "")}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      stream: false,
      ...(replyRoom ? { options: { num_ctx: window } } : {}),
      messages: [{ role: "system", content: systemPrompt }, ...turns],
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
    answeredBy: data.model,
    stoppedEarly: data.done_reason === "length",
  };
}

function copyImages(workDir: string, imagePaths: string[] = []): string[] {
  return imagePaths.filter((image) => fs.existsSync(image)).map((image, index) => {
    const destination = path.join(workDir, `image-${index + 1}${path.extname(image).toLowerCase() || ".jpg"}`);
    fs.copyFileSync(image, destination, fs.constants.COPYFILE_EXCL);
    return destination;
  });
}

let claudeTakesEffort: Promise<boolean> | undefined;
/** Older releases stop at an unknown option, so ask before using a newer one. */
function supportsEffort(): Promise<boolean> {
  return (claudeTakesEffort ??= execTool("claude", ["--version"], { env: childEnv(), timeout: 5000, killSignal: "SIGKILL" })
    .then(({ stdout }) => {
      const [, major, minor, patch] = stdout.match(/^(\d+)\.(\d+)\.(\d+)\b/)?.map(Number) ?? [];
      return major > 2 || (major === 2 && (minor > 1 || (minor === 1 && patch >= 314)));
    })
    .catch(() => {
      claudeTakesEffort = undefined;
      return false;
    }));
}

/** The CLI's JSON result, or its plain text if the format ever changes. */
function readClaudeResult(stdout: string) {
  try {
    const data = JSON.parse(stdout);
    if (typeof data?.result !== "string") throw new Error("no result");
    const usage = data.usage ?? {};
    const cached = usage.cache_read_input_tokens ?? 0;
    const answered = Object.entries((data.modelUsage ?? {}) as Record<string, { outputTokens?: number }>)
      .sort(([, a], [, b]) => (b.outputTokens ?? 0) - (a.outputTokens ?? 0))[0]?.[0];
    return {
      text: data.result.trim() as string,
      failed: data.is_error === true,
      tokensIn: (usage.input_tokens ?? 0) + cached + (usage.cache_creation_input_tokens ?? 0),
      tokensOut: usage.output_tokens ?? 0,
      cachedTokens: cached,
      answeredBy: answered,
      stoppedEarly: data.stop_reason === "max_tokens",
    };
  } catch {
    return { text: stdout.trim(), failed: false, tokensIn: 0, tokensOut: 0, cachedTokens: 0 };
  }
}

async function callClaudeCli(
  model: string,
  systemPrompt: string,
  userPrompt: string,
  imagePaths?: string[],
  documents?: string,
  hasAttachedFiles = false,
  /** Set for conversations. */
  wantedEffort?: Effort
): Promise<LlmCallResult> {
  let input: string | undefined;
  const effort = wantedEffort && (await supportsEffort()) ? wantedEffort : undefined;
  const webTools = hasAttachedFiles ? "WebSearch" : "WebSearch,WebFetch";
  const args = (workDir: string) => {
    const localImages = copyImages(workDir, imagePaths);
    const augmented = localImages.length
      ? `${userPrompt}\n\nRead these prepared images before answering:\n${localImages.join("\n")}`
      : userPrompt;
    // Long project conversations can exceed Windows command-line limits.
    input = documents ? `${augmented}\n\n${documents}` : augmented;
    const limit = Math.max(wantedEffort ? 4 : 2, localImages.length + 1);
    const context = wantedEffort
      ? `${systemPrompt}\n\nMost replies need no tools. Search the web only when the answer turns on current facts, and use at most ${limit} tool calls.`
      : `${systemPrompt}\n\n[SPEED & TOOL BUDGET]: Use at most ${limit} tool calls, then write your response.`;
    const contextFile = path.join(workDir, "context.txt");
    fs.writeFileSync(contextFile, context, { mode: 0o600 });
    const flags = [
      // A conversation replaces the CLI's own prompt, which is written for a coding agent.
      "-p", effort ? "--system-prompt-file" : "--append-system-prompt-file", contextFile,
      "--output-format", "json",
      ...(effort ? ["--effort", effort] : []),
      "--safe-mode", "--setting-sources", "", "--no-session-persistence",
      "--permission-mode", "dontAsk",
      "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}',
      "--tools", `Read,${webTools}`,
      "--disallowedTools", "mcp__*",
      "--allowedTools", webTools,
      "--settings", JSON.stringify({
        disableAllHooks: true,
        permissions: { blockReadsOutsideWorkingDirectories: true, blockWritesOutsideWorkingDirectories: true },
      }),
    ];
    if (validClaudeModel) flags.push("--model", model);
    return flags;
  };
  const validClaudeModel =
    model === "sonnet" ||
    model === "opus" ||
    model === "haiku" ||
    model.startsWith("claude-");
  try {
    const { stdout } = await runCliProcess("claude", args, 240_000, undefined, () => input);
    const { failed, ...reply } = readClaudeResult(stdout);
    if (failed) throw new Error(reply.text.slice(0, 200) || "Claude could not answer.");
    return {
      ...reply,
      provider: "claude-cli",
      model: validClaudeModel ? model : "claude-pro",
      costUsd: 0,
      ...(effort ? { effort } : {}),
    };
  } catch (err) {
    const e = err as { code?: string; message?: string };
    if (e.code === "ENOENT") {
      throw new Error(
        "Claude Code CLI ('claude') is not installed yet. Run: curl -fsSL https://claude.ai/install.sh | bash && claude"
      );
    }
    throw new Error(
      `Claude CLI error: ${e.message || "Make sure you ran 'claude' in Terminal to log in with Claude Pro."}`
    );
  }
}

async function callCodexCli(
  model: string,
  systemPrompt: string,
  userPrompt: string,
  imagePaths?: string[],
  documents?: string,
  hasAttachedFiles = false,
  effort: Effort = "low"
): Promise<LlmCallResult> {
  const combined = `${systemPrompt}\n\n---\nUser request:\n${userPrompt}`;
  const resultFile = "reply.txt";
  const validCodexModel =
    Boolean(model) &&
    model !== "default" &&
    !model.includes("demo") &&
    !model.includes("gemini") &&
    !model.includes("claude");
  const args = (workDir: string) => {
    const readPaths = new Set([workDir, ...TOOL_DIRS]);
    const readRules = Array.from(readPaths, (file) => `${JSON.stringify(file)}="read"`).join(",");
    const flags = [
      "exec", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config", "--ignore-rules", "--strict-config",
      "-c", 'default_permissions="chat"',
      "-c", `permissions.chat.filesystem={":minimal"="read",${readRules}}`,
      "-c", "permissions.chat.network.enabled=false",
      "-c", 'approval_policy="never"',
      "-c", `model_reasoning_effort="${effort}"`,
      // "cached" searches without visiting pages, so a file can't send data to one.
      "-c", `web_search="${hasAttachedFiles ? "cached" : "live"}"`,
      "-o", path.join(workDir, resultFile),
    ];
    for (const img of (imagePaths || []).filter((p) => fs.existsSync(p))) flags.push("-i", img);
    if (validCodexModel) flags.push("--model", model);
    return [...flags, "-"];
  };

  try {
    const { stdout } = await runCliProcess("codex", args, hasAttachedFiles || effort !== "low" ? 240_000 : 120_000, resultFile,
      () => (documents ? `${combined}\n\n${documents}` : combined));
    return {
      text: stdout.trim(),
      provider: "codex-cli",
      model: validCodexModel ? model : "chatgpt-plus",
      tokensIn: 0,
      tokensOut: 0,
      cachedTokens: 0,
      costUsd: 0,
      effort,
    };
  } catch (err) {
    const e = err as { code?: string; message?: string };
    if (e.code === "ENOENT") {
      throw new Error(
        "OpenAI Codex CLI ('codex') is not installed yet. Run: sudo npm install -g @openai/codex && codex"
      );
    }
    throw new Error(
      `Codex CLI error: ${e.message || "Make sure you ran 'codex' in Terminal to log in with ChatGPT Plus."}`
    );
  }
}

async function callAntigravityCli(
  model: string,
  systemPrompt: string,
  userPrompt: string,
  imagePaths?: string[],
  documents?: string
): Promise<LlmCallResult> {
  const validModel = Boolean(model) && model !== "default" && !model.includes("demo");
  const args = (workDir: string) => {
    const localImages = copyImages(workDir, imagePaths);
    const imageNote = localImages.length
      ? `\n\nRead these prepared images before answering:\n${localImages.join("\n")}`
      : "";
    const documentFile = path.join(workDir, "attached-documents.txt");
    if (documents) fs.writeFileSync(documentFile, documents, { mode: 0o600 });
    const documentNote = documents ? `\n\nRead the attached documents before answering:\n${documentFile}` : "";
    const combined = `${systemPrompt}\n\n---\nUser request:\n${userPrompt}${imageNote}${documentNote}`;
    let request = combined;
    if (combined.length > 20000 || Buffer.byteLength(combined) > 60000) {
      const requestFile = path.join(workDir, "request.txt");
      fs.writeFileSync(requestFile, combined, {mode: 0o600});
      request = "Read the creator brief and user request in request.txt in this workspace, then answer the request.";
    }
    const flags = ["--mode", "default", "--sandbox", "-p", request];
    if (validModel) flags.push("--model", model);
    return flags;
  };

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
    const e = err as { code?: string; message?: string };
    if (e.code === "ENOENT") {
      throw new Error(
        "Google Antigravity CLI ('agy') is not installed yet. Run: curl -fsSL https://antigravity.google/cli/install.sh | bash && agy"
      );
    }
    throw new Error(
      `Antigravity CLI error: ${e.message || "Make sure you ran 'agy' in Terminal to sign in."}`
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
