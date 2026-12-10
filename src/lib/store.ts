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
  "AskLibz"
);
const BACKUP_DB_PATH = path.join(BACKUP_DIR, "db.backup.json");
const BRAIN_DIR = path.join(DATA_DIR, "brain");
const BRAIN_TEMPLATES_DIR = path.join(DATA_DIR, "brain-templates");
const PERSONAS_DIR = path.join(DATA_DIR, "personas");
const SKILLS_DIR = path.join(DATA_DIR, "skills");

const DEFAULT_SETTINGS: SettingsConfig = {
  onboardingCompleted: false,
  profile: {
    creatorName: "Creator",
    studioName: "AskLibz Studio",
    initials: "AL",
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

export function readDb(): DatabaseState {
  ensureDirs();
  if (!fs.existsSync(DB_PATH)) {
    // Auto-restore from permanent Mac backup if repo was re-cloned or moved
    if (fs.existsSync(BACKUP_DB_PATH)) {
      try {
        fs.copyFileSync(BACKUP_DB_PATH, DB_PATH);
      } catch {
        // Fall through to seed
      }
    }
  }
  if (!fs.existsSync(DB_PATH)) {
    const seed = createSeedState();
    writeDb(seed);
    return seed;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, "utf-8");
    const parsed = JSON.parse(raw) as Partial<DatabaseState>;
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
  } catch {
    const seed = createSeedState();
    writeDb(seed);
    return seed;
  }
}

export function writeDb(state: DatabaseState): void {
  ensureDirs();
  const payload = JSON.stringify(state, null, 2);
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, payload, "utf-8");
  fs.renameSync(tmpPath, DB_PATH);

  // Keep a permanent local backup outside the repo so re-cloning never wipes links/chats
  try {
    if (!fs.existsSync(BACKUP_DIR)) {
      fs.mkdirSync(BACKUP_DIR, { recursive: true });
    }
    const backupTmp = `${BACKUP_DB_PATH}.tmp`;
    fs.writeFileSync(backupTmp, payload, "utf-8");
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
