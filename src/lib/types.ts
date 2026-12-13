import type { ChatFile } from "./attachment-types";

import type { ExportResolution } from "./export-resolution";

export type Platform = "youtube" | "instagram" | "tiktok" | "twitter";

export type PipelineStage =
  | "idea"
  | "scripting"
  | "filming"
  | "editing"
  | "ready"
  | "scheduled";

export type AgentRole =
  | "chief"
  | "researcher"
  | "scriptwriter"
  | "outreach"
  | "editor";

export type ProviderId =
  | "demo"
  | "claude-cli"
  | "codex-cli"
  | "antigravity-cli"
  | "openrouter"
  | "grok"
  | "anthropic"
  | "openai"
  | "gemini"
  | "ollama";

export interface VideoMeta {
  duration: number;
  width: number;
  height: number;
  fps: number;
  sizeBytes: number;
  hasAudio: boolean;
}

export interface SpeechSegment {
  start: number;
  end: number;
}

export interface RenderStats {
  originalDuration: number;
  editedDuration: number;
  removedSeconds: number;
  segmentsKept: number;
  aspectMode: "original" | "vertical-crop" | "vertical-blur";
  captionsBurned: boolean;
  captionCount: number;
  transcriptionSource: "whisper" | "script" | "none";
  renderedAt: string;
}

export interface RankedHook {
  rank: number;
  archetype: string;
  hook: string;
  why: string;
}

export interface SavedScript {
  id: string;
  title: string;
  folder: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface ContentCard {
  id: string;
  title: string;
  hook: string;
  platforms: Platform[];
  stage: PipelineStage;
  researchNotes: string;
  referenceUrl?: string;
  referenceTranscript?: string;
  formatBreakdown?: string;
  rankedHooks?: RankedHook[];
  script: string;
  scripts?: SavedScript[];
  scriptFolders?: string[];
  footagePath: string;
  editNotes: string;
  renderedVideoPath?: string;
  srtPath?: string;
  premiereXmlPath?: string;
  transcript?: string;
  videoMeta?: VideoMeta;
  lastRenderStats?: RenderStats;
  uploads?: { provider: "youtube" | "x"; id: string; createdAt: string; visibility?: string }[];
  publishTitle?: string;
  publishCaption?: string;
  firstComment?: string;
  commentReplies?: string;
  dmTemplate?: string;
  scheduledFor?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OutreachLead {
  id: string;
  brand: string;
  contactName: string;
  contactEmail: string;
  category: string;
  estimatedDeal: string;
  pitchAngle: string;
  emailSubject: string;
  emailBody: string;
  status: "draft" | "approved" | "sent" | "replied";
  createdAt: string;
}

export interface VideoJobLog {
  time: string;
  message: string;
}

export interface VideoJob {
  id: string;
  title: string;
  prompt: string;
  revisionBrief?: string;
  footagePaths: string[];
  referencePath?: string;
  referenceUrl?: string;
  workDir: string;
  outputVideoPath?: string;
  outputDurationSec?: number;
  exportResolution?: ExportResolution;
  outputVersion?: number;
  status: "running" | "completed" | "failed" | "canceled";
  claudeSessionId?: string;
  version: number;
  logs: VideoJobLog[];
  summary?: string;
  error?: string;
  cardId?: string;
  createdAt: string;
  updatedAt: string;
  finishedAt?: string;
}

export interface ChatMessage {
  id: string;
  cardId?: string;
  sender: "user" | AgentRole;
  content: string;
  model?: string;
  costUsd?: number;
  tokensIn?: number;
  tokensOut?: number;
  cachedTokens?: number;
  videoJobId?: string;
  attachments?: {
    footagePaths?: string[];
    referencePath?: string;
    referenceUrl?: string;
    files?: ChatFile[];
  };
  createdAt: string;
}

export interface CostLog {
  id: string;
  agent: AgentRole;
  provider: ProviderId;
  model: string;
  tokensIn: number;
  tokensOut: number;
  cachedTokens: number;
  costUsd: number;
  createdAt: string;
}

export interface RoleModelConfig {
  provider: ProviderId;
  model: string;
}

export interface AlertReplyOption {
  id: string;
  label: string;
  subject: string;
  body: string;
}

export interface ProactiveAlert {
  id: string;
  kind: "brand_deal" | "follow_up" | "trend_nudge";
  title: string;
  summary: string;
  fromName?: string;
  fromEmail?: string;
  originalSubject?: string;
  originalSnippet?: string;
  emailMessageId?: string;
  leadId?: string;
  options: AlertReplyOption[];
  status: "unread" | "replied" | "dismissed";
  createdAt: string;
}

export interface ProactiveConfig {
  enabled: boolean;
  gmailAddress: string;
  gmailAppPassword: string;
  pollIntervalMin: number;
  macNotifications: boolean;
  telegramBotToken: string;
  telegramChatId: string;
  lastCheckedAt?: string;
  lastError?: string;
}

export interface ChannelPluginsConfig {
  youtube: {
    connected: boolean;
    handle: string;
    channelUrl: string;
    apiKey: string;
  };
  instagram: {
    connected: boolean;
    handle: string;
    accessToken: string;
    accountId: string;
  };
  tiktok: {
    connected: boolean;
    handle: string;
    clientKey: string;
    clientSecret: string;
    accessToken: string;
    refreshToken: string;
    expiresAt?: number;
    openId?: string;
    codeVerifier?: string;
    oauthState?: string;
  };
  twitter?: {
    connected: boolean;
    handle: string;
    bearerToken?: string;
  };
}

export interface CustomAgentConfig {
  name: string;
  roleLabel?: string;
}

export interface StudioProfileConfig {
  creatorName: string;
  studioName: string;
  initials: string;
}

export interface SettingsConfig {
  onboardingCompleted?: boolean;
  profile: StudioProfileConfig;
  customAgents?: Partial<Record<AgentRole, CustomAgentConfig>>;
  apiKeys: {
    openrouter: string;
    grok?: string;
    anthropic: string;
    openai: string;
    gemini: string;
  };
  ollamaBaseUrl: string;
  dailyBudgetUsd: number;
  promptCachingEnabled: boolean;
  roleModels: Record<AgentRole, RoleModelConfig>;
  proactive: ProactiveConfig;
  plugins: ChannelPluginsConfig;
}

export interface CreatorMemory {
  id: string;
  text: string;
  sourceId?: string;
  updatedAt: string;
}

export interface DatabaseState {
  memories?: CreatorMemory[];
  dismissedSuggestions?: string[];
  cards: ContentCard[];
  leads: OutreachLead[];
  messages: ChatMessage[];
  costLogs: CostLog[];
  videoJobs: VideoJob[];
  alerts: ProactiveAlert[];
  seenEmailIds: string[];
  settings: SettingsConfig;
}

export interface BrainFile {
  name: string;
  filename: string;
  content: string;
}
