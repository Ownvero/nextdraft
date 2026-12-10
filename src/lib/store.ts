import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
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
const BACKUP_DIR = path.join(
  os.homedir(),
  "Library",
  "Application Support",
  "Nextdraft"
);
const BACKUP_DB_PATH = path.join(BACKUP_DIR, "db.backup.json");
// Pre-rebrand (AskLibz) backup location, read only as a fallback.
const LEGACY_BACKUP_DB_PATH = path.join(
  os.homedir(),
  "Library",
  "Application Support",
  "AskLibz",
  "db.backup.json"
);
const LEGACY_STUDIO_NAMES = new Set(["AskLibz", "AskLibz Studio"]);
const BRAIN_DIR = path.join(DATA_DIR, "brain");
const BRAIN_TEMPLATES_DIR = path.join(DATA_DIR, "brain-templates");
const PERSONAS_DIR = path.join(DATA_DIR, "personas");
const SKILLS_DIR = path.join(DATA_DIR, "skills");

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
  postizApiUrl: "",
  postizApiKey: "",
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
    settings: DEFAULT_SETTINGS,
  };
}

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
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
  return {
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

function tryReadJsonDb(filePath: string): DatabaseState | null {
  if (!fs.existsSync(filePath)) return null;
  try {
    const raw = fs.readFileSync(filePath, "utf-8");
    const parsed = JSON.parse(raw) as Partial<DatabaseState>;
    if (!parsed || typeof parsed !== "object") return null;
    return normalizeDb(parsed);
  } catch {
    return null;
  }
}

export function readDb(): DatabaseState {
  ensureDirs();
  if (!fs.existsSync(DB_PATH)) {
    // Auto-restore from permanent local backup if repo was re-cloned or moved
    const restored =
      tryReadJsonDb(BACKUP_DB_PATH) ?? tryReadJsonDb(LEGACY_BACKUP_DB_PATH);
    if (restored) {
      writeDb(restored, { skipBackup: true });
      return restored;
    }
    const seed = createSeedState();
    writeDb(seed, { skipBackup: true });
    return seed;
  }

  const loaded = tryReadJsonDb(DB_PATH);
  if (loaded) return loaded;

  // Preserve corrupted DB file and recover from backup without wiping the backup
  try {
    fs.copyFileSync(DB_PATH, `${DB_PATH}.corrupt.${Date.now()}.json`);
  } catch {}

  const recovered =
    tryReadJsonDb(BACKUP_DB_PATH) ?? tryReadJsonDb(LEGACY_BACKUP_DB_PATH);
  if (recovered) {
    writeDb(recovered, { skipBackup: true });
    return recovered;
  }

  return createSeedState();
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

  // Keep a local backup outside the repo so re-cloning never wipes links/chats
  try {
    if (!fs.existsSync(BACKUP_DIR)) {
      fs.mkdirSync(BACKUP_DIR, { recursive: true, mode: 0o700 });
    }
    const backupTmp = `${BACKUP_DB_PATH}.${nonce}.tmp`;
    fs.writeFileSync(backupTmp, payload, { encoding: "utf-8", mode: 0o600 });
    fs.renameSync(backupTmp, BACKUP_DB_PATH);
  } catch {
    // Non-fatal
  }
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

export function readPersona(role: AgentRole): string {
  ensureDirs();
  const filePath = path.join(PERSONAS_DIR, `${role}.md`);
  if (!fs.existsSync(filePath)) return `You are the ${role} agent.`;
  return fs.readFileSync(filePath, "utf-8");
}

export function readPersonaFiles(): BrainFile[] {
  ensureDirs();
  const files = fs
    .readdirSync(PERSONAS_DIR)
    .filter((f) => f.endsWith(".md"))
    .sort();
  return files.map((filename) => ({
    name: filename.replace(/\.md$/, ""),
    filename,
    content: fs.readFileSync(path.join(PERSONAS_DIR, filename), "utf-8"),
  }));
}

export function writePersonaFile(filename: string, content: string): void {
  ensureDirs();
  const safeName = path.basename(filename);
  if (!safeName.endsWith(".md")) {
    throw new Error("Persona files must end in .md");
  }
  fs.writeFileSync(path.join(PERSONAS_DIR, safeName), content, "utf-8");
}

export function readSkillFiles(): BrainFile[] {
  ensureDirs();
  const files = fs
    .readdirSync(SKILLS_DIR)
    .filter((f) => f.endsWith(".md"))
    .sort();
  return files.map((filename) => ({
    name: filename.replace(/\.md$/, ""),
    filename,
    content: fs.readFileSync(path.join(SKILLS_DIR, filename), "utf-8"),
  }));
}

export function readSkill(name: string): string {
  ensureDirs();
  const safeName = path.basename(name.endsWith(".md") ? name : `${name}.md`);
  const filePath = path.join(SKILLS_DIR, safeName);
  if (!fs.existsSync(filePath)) return "";
  return fs.readFileSync(filePath, "utf-8");
}

export function writeSkillFile(filename: string, content: string): void {
  ensureDirs();
  const safeName = path.basename(filename);
  if (!safeName.endsWith(".md")) {
    throw new Error("Skill files must end in .md");
  }
  fs.writeFileSync(path.join(SKILLS_DIR, safeName), content, "utf-8");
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
