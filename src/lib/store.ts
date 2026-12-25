import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { appDataDir } from "./platform";
import type {
  AgentRole,
  BrainFile,
  ContentCard,
  CostLog,
  DatabaseState,
  OutreachLead,
  SettingsConfig,
} from "./types";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "db.json");
const BACKUP_DIR = appDataDir("Nextdraft");
const BACKUP_DB_PATH = path.join(BACKUP_DIR, "db.backup.json");
// Pre-rebrand (AskLibz) backup location, read only as a fallback.
const LEGACY_BACKUP_DB_PATHS = [
  path.join(appDataDir("AskLibz"), "db.backup.json"),
  // Before Windows/Linux support every OS used the macOS location.
  ...(process.platform === "darwin"
    ? []
    : ["Nextdraft", "AskLibz"].map((name) =>
        path.join(os.homedir(), "Library", "Application Support", name, "db.backup.json"))),
];

function readAnyBackup(): DatabaseState | null {
  for (const file of [BACKUP_DB_PATH, ...LEGACY_BACKUP_DB_PATHS]) {
    const db = tryReadJsonDb(file);
    if (db) return db;
  }
  return null;
}
const LEGACY_STUDIO_NAMES = new Set(["AskLibz", "AskLibz Studio"]);
const BRAIN_DIR = path.join(DATA_DIR, "brain");
const BRAIN_TEMPLATES_DIR = path.join(DATA_DIR, "brain-templates");
const PERSONAS_DIR = path.join(DATA_DIR, "personas");
const SKILLS_DIR = path.join(DATA_DIR, "skills");
// The user's edited agents and skills. The shipped files above are tracked by
// git, and the updater refuses to run over local edits, so they stay untouched.
const CUSTOM_DIR = path.join(DATA_DIR, "custom");

const DEFAULT_SETTINGS: SettingsConfig = {
  onboardingCompleted: false,
  profile: {
    creatorName: "Creator",
    studioName: "Nextdraft",
    initials: "ND",
  },
  apiKeys: {
    openrouter: "",
    grok: "",
    anthropic: "",
    openai: "",
    gemini: "",
  },
  ollamaBaseUrl: process.env.OLLAMA_BASE_URL || "http://localhost:11434",
  dailyBudgetUsd: 2.0,
  promptCachingEnabled: true,
  roleModels: {
    chief: { provider: "codex-cli", model: "default" },
    researcher: { provider: "codex-cli", model: "default" },
    scriptwriter: { provider: "claude-cli", model: "sonnet" },
    outreach: { provider: "claude-cli", model: "sonnet" },
    editor: { provider: "claude-cli", model: "opus" },
  },
  proactive: {
    enabled: false,
    gmailAddress: "",
    gmailAppPassword: "",
    pollIntervalMin: 5,
    macNotifications: true,
    telegramBotToken: "",
    telegramChatId: "",
  },
  plugins: {
    youtube: { connected: false, handle: "", channelUrl: "", apiKey: "" },
    instagram: { connected: false, handle: "", accessToken: "", accountId: "" },
    tiktok: {
      connected: false,
      handle: "",
      clientKey: "",
      clientSecret: "",
      accessToken: "",
      refreshToken: "",
    },
    twitter: {
      connected: false,
      handle: "",
      bearerToken: "",
    },
  },
  customAgents: {},
};

function createSeedState(): DatabaseState {
  return {
    cards: [],
    leads: [],
    messages: [],
    costLogs: [],
    videoJobs: [],
    alerts: [],
    seenEmailIds: [],
    settings: structuredClone(DEFAULT_SETTINGS),
  };
}

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  if (!fs.existsSync(BRAIN_DIR)) fs.mkdirSync(BRAIN_DIR, { recursive: true });
  if (!fs.existsSync(PERSONAS_DIR)) fs.mkdirSync(PERSONAS_DIR, { recursive: true });
  if (!fs.existsSync(SKILLS_DIR)) fs.mkdirSync(SKILLS_DIR, { recursive: true });

  // For fresh open-source clones, seed data/brain/*.md from data/brain-templates/
  if (fs.existsSync(BRAIN_TEMPLATES_DIR)) {
    const existingBrain = fs
      .readdirSync(BRAIN_DIR)
      .filter((f) => f.endsWith(".md"));
    if (existingBrain.length === 0) {
      const templates = fs
        .readdirSync(BRAIN_TEMPLATES_DIR)
        .filter((f) => f.endsWith(".md"));
      for (const file of templates) {
        fs.copyFileSync(
          path.join(BRAIN_TEMPLATES_DIR, file),
          path.join(BRAIN_DIR, file)
        );
      }
    }
  }
}

function normalizeDb(parsed: Partial<DatabaseState>): DatabaseState {
  const legacyName = parsed.settings?.profile?.studioName;
  if (legacyName && LEGACY_STUDIO_NAMES.has(legacyName)) {
    parsed = {
      ...parsed,
      settings: {
        ...parsed.settings!,
        profile: { ...parsed.settings!.profile!, studioName: DEFAULT_SETTINGS.profile!.studioName },
      },
    };
  }
  // Postiz was removed: drop its stored URL/API key so the key is not kept on disk.
  if (parsed.settings) {
    const legacy = parsed.settings as Partial<SettingsConfig> & { postizApiUrl?: unknown; postizApiKey?: unknown };
    delete legacy.postizApiUrl;
    delete legacy.postizApiKey;
  }
  if (parsed.cards) {
    parsed.cards = parsed.cards.map((c) => {
      const { postizPostId: _drop, ...rest } = c as typeof c & { postizPostId?: string };
      return rest;
    });
  }
  return {
    memories: parsed.memories ?? [],
    dismissedSuggestions: parsed.dismissedSuggestions ?? [],
    summaries: parsed.summaries ?? [],
    editingBriefs: parsed.editingBriefs ?? [],
    cards: parsed.cards ?? [],
    leads: parsed.leads ?? [],
    messages: parsed.messages ?? [],
    costLogs: parsed.costLogs ?? [],
    videoJobs: parsed.videoJobs ?? [],
    alerts: parsed.alerts ?? [],
    seenEmailIds: parsed.seenEmailIds ?? [],
    settings: {
      ...DEFAULT_SETTINGS,
      ...(parsed.settings ?? {}),
      profile: {
        ...DEFAULT_SETTINGS.profile,
        ...(parsed.settings?.profile ?? {}),
      },
      apiKeys: {
        ...DEFAULT_SETTINGS.apiKeys,
        ...(parsed.settings?.apiKeys ?? {}),
      },
      roleModels: {
        ...DEFAULT_SETTINGS.roleModels,
        ...(parsed.settings?.roleModels ?? {}),
      },
      proactive: {
        ...DEFAULT_SETTINGS.proactive,
        ...(parsed.settings?.proactive ?? {}),
      },
      plugins: {
        youtube: {
          ...DEFAULT_SETTINGS.plugins.youtube,
          ...(parsed.settings?.plugins?.youtube ?? {}),
        },
        instagram: {
          ...DEFAULT_SETTINGS.plugins.instagram,
          ...(parsed.settings?.plugins?.instagram ?? {}),
        },
        tiktok: {
          ...DEFAULT_SETTINGS.plugins.tiktok,
          ...(parsed.settings?.plugins?.tiktok ?? {}),
        },
        twitter: {
          ...DEFAULT_SETTINGS.plugins.twitter!,
          ...(parsed.settings?.plugins?.twitter ?? {}),
        },
      },
      customAgents: {
        ...(parsed.settings?.customAgents ?? {}),
      },
    },
  };
}

export class DbRecoveryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DbRecoveryError";
  }
}

type ReadResult =
  | { status: "missing" }
  | { status: "ok"; db: DatabaseState }
  | { status: "corrupt"; error: string };

function readJsonDbFile(filePath: string): ReadResult {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf-8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { status: "missing" };
    return { status: "corrupt", error: (err as Error).message };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<DatabaseState>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { status: "corrupt", error: "not a JSON object" };
    }
    return { status: "ok", db: normalizeDb(parsed) };
  } catch {
    return { status: "corrupt", error: "invalid database JSON" };
  }
}

function tryReadJsonDb(filePath: string): DatabaseState | null {
  const r = readJsonDbFile(filePath);
  return r.status === "ok" ? r.db : null;
}

const quarantined = new Map<string, string>();

function quarantine(filePath: string): string | null {
  let key = filePath;
  try {
    const st = fs.statSync(filePath);
    key = `${filePath}:${st.mtimeMs}:${st.size}`;
  } catch {}
  const already = quarantined.get(key);
  if (already) return already;
  const dest = `${filePath}.corrupt.${Date.now()}.json`;
  try {
    fs.copyFileSync(filePath, dest, fs.constants.COPYFILE_EXCL);
    fs.chmodSync(dest, 0o600);
    quarantined.set(key, dest);
    return dest;
  } catch {
    return null;
  }
}

function hasUserData(db: DatabaseState): boolean {
  return Boolean(
    db.settings.onboardingCompleted ||
      db.memories?.length ||
      db.cards.length ||
      db.messages.length ||
      db.leads.length ||
      db.videoJobs.length
  );
}

export function readDb(): DatabaseState {
  ensureDirs();
  const primary = readJsonDbFile(DB_PATH);
  if (primary.status === "ok") return primary.db;

  if (primary.status === "corrupt") {
    // Keep the damaged file for manual recovery, then fall back to a backup.
    const saved = quarantine(DB_PATH);
    const recovered =
      readAnyBackup();
    if (recovered) {
      writeDb(recovered, { skipBackup: true });
      return recovered;
    }
    // Never replace the user's data with seed state: stop with an explicit error.
    throw new DbRecoveryError(
      `data/db.json is unreadable (${primary.error}) and no valid backup was found. ` +
        `A copy was kept${saved ? ` at ${path.basename(saved)}` : ""}. ` +
        "Fix or restore data/db.json, or delete it to start fresh, then reload."
    );
  }

  // Missing: fresh clone, re-clone or moved folder. Restore from the backup if any.
  const restored =
    readAnyBackup();
  if (restored) {
    writeDb(restored, { skipBackup: true });
    return restored;
  }
  const seed = createSeedState();
  writeDb(seed, { skipBackup: true });
  return seed;
}

export function writeDb(
  state: DatabaseState,
  opts?: { skipBackup?: boolean }
): void {
  ensureDirs();
  const payload = JSON.stringify(state, null, 2);
  const nonce = `${process.pid}.${crypto.randomBytes(4).toString("hex")}`;
  const tmpPath = `${DB_PATH}.${nonce}.tmp`;
  fs.writeFileSync(tmpPath, payload, { encoding: "utf-8", mode: 0o600 });
  fs.renameSync(tmpPath, DB_PATH);

  if (opts?.skipBackup) return;

  // Keep a local backup outside the repo so re-cloning never wipes links/chats.
  try {
    if (!fs.existsSync(BACKUP_DIR)) {
      fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
    }
    const existing = readJsonDbFile(BACKUP_DB_PATH);
    if (existing.status === "ok" && hasUserData(existing.db) && !hasUserData(state)) {
      // Refuse to replace a backup holding real data with an empty state.
      return;
    }
    if (existing.status === "corrupt") quarantine(BACKUP_DB_PATH);
    if (existing.status === "ok") {
      const prevTmp = `${BACKUP_DB_PATH}.${nonce}.prev.tmp`;
      fs.copyFileSync(BACKUP_DB_PATH, prevTmp);
      fs.chmodSync(prevTmp, 0o600);
      fs.renameSync(prevTmp, path.join(BACKUP_DIR, "db.backup.prev.json"));
    }
    const backupTmp = `${BACKUP_DB_PATH}.${nonce}.tmp`;
    fs.writeFileSync(backupTmp, payload, { encoding: "utf-8", mode: 0o600 });
    fs.renameSync(backupTmp, BACKUP_DB_PATH);
  } catch {
    // Non-fatal: the primary write already succeeded.
  }
}

/**
 * Commit against the latest state in the local server's event loop. Await
 * external work before calling this function. Return undefined to skip a write.
 */
export function updateDb<T>(mutate: (db: DatabaseState) => T | undefined): T | undefined {
  const db = readDb();
  const result = mutate(db);
  if (result instanceof Promise) {
    throw new TypeError("Database updates must be synchronous");
  }
  if (result !== undefined) writeDb(db);
  return result;
}

export function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString("hex")}`;
}

export function readBrainFiles(): BrainFile[] {
  ensureDirs();
  const files = fs
    .readdirSync(BRAIN_DIR)
    .filter((f) => f.endsWith(".md"))
    .sort();
  return files.map((filename) => ({
    name: filename.replace(/\.md$/, ""),
    filename,
    content: fs.readFileSync(path.join(BRAIN_DIR, filename), "utf-8"),
  }));
}

export function writeBrainFile(filename: string, content: string): void {
  ensureDirs();
  const safeName = path.basename(filename);
  if (!safeName.endsWith(".md")) {
    throw new Error("Brain files must end in .md");
  }
  fs.writeFileSync(path.join(BRAIN_DIR, safeName), content, "utf-8");
}

function listMarkdown(dir: string): string[] {
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".md")) : [];
}

/** The user's version of a shipped file if they edited it, else the shipped one. */
function readEditable(dir: string, filename: string): string | null {
  for (const file of [path.join(CUSTOM_DIR, path.basename(dir), filename), path.join(dir, filename)]) {
    if (fs.existsSync(file)) return fs.readFileSync(file, "utf-8");
  }
  return null;
}

function readEditableFiles(dir: string): BrainFile[] {
  ensureDirs();
  const names = new Set([...listMarkdown(dir), ...listMarkdown(path.join(CUSTOM_DIR, path.basename(dir)))]);
  return [...names].sort().map((filename) => ({
    name: filename.replace(/\.md$/, ""),
    filename,
    content: readEditable(dir, filename) ?? "",
  }));
}

function writeEditable(dir: string, filename: string, content: string): void {
  ensureDirs();
  const customDir = path.join(CUSTOM_DIR, path.basename(dir));
  const custom = path.join(customDir, filename);
  const shipped = path.join(dir, filename);
  const normalize = (text: string) => text.replace(/\r\n/g, "\n");
  if (fs.existsSync(shipped) && normalize(fs.readFileSync(shipped, "utf-8")) === normalize(content)) {
    // Back to the original: follow future updates to this file again.
    fs.rmSync(custom, { force: true });
    return;
  }
  fs.mkdirSync(customDir, { recursive: true });
  fs.writeFileSync(custom, content, "utf-8");
}

export function readPersona(role: AgentRole): string {
  return readEditable(PERSONAS_DIR, `${role}.md`) ?? `You are the ${role} agent.`;
}

export function readPersonaFiles(): BrainFile[] {
  return readEditableFiles(PERSONAS_DIR);
}

export function writePersonaFile(filename: string, content: string): void {
  const safeName = path.basename(filename);
  if (!safeName.endsWith(".md")) {
    throw new Error("Persona files must end in .md");
  }
  writeEditable(PERSONAS_DIR, safeName, content);
}

export function readSkillFiles(): BrainFile[] {
  return readEditableFiles(SKILLS_DIR);
}

export function readSkill(name: string): string {
  return readEditable(SKILLS_DIR, path.basename(name.endsWith(".md") ? name : `${name}.md`)) ?? "";
}

export function writeSkillFile(filename: string, content: string): void {
  const safeName = path.basename(filename);
  if (!safeName.endsWith(".md")) {
    throw new Error("Skill files must end in .md");
  }
  writeEditable(SKILLS_DIR, safeName, content);
}

export function getTodaySpendUsd(costLogs: CostLog[]): number {
  const todayPrefix = new Date().toISOString().slice(0, 10);
  return costLogs
    .filter((l) => l.createdAt.startsWith(todayPrefix))
    .reduce((sum, l) => sum + l.costUsd, 0);
}

export function getMonthSpendUsd(costLogs: CostLog[]): number {
  const monthPrefix = new Date().toISOString().slice(0, 7);
  return costLogs
    .filter((l) => l.createdAt.startsWith(monthPrefix))
    .reduce((sum, l) => sum + l.costUsd, 0);
}

export function addCard(
  input: Omit<ContentCard, "id" | "createdAt" | "updatedAt">
): ContentCard {
  const db = readDb();
  const now = new Date().toISOString();
  const card: ContentCard = {
    ...input,
    id: makeId("card"),
    createdAt: now,
    updatedAt: now,
  };
  db.cards.unshift(card);
  writeDb(db);
  return card;
}

export function addLead(
  input: Omit<OutreachLead, "id" | "createdAt">
): OutreachLead {
  const db = readDb();
  const lead: OutreachLead = {
    ...input,
    id: makeId("lead"),
    createdAt: new Date().toISOString(),
  };
  db.leads.unshift(lead);
  writeDb(db);
  return lead;
}
