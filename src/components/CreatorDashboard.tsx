"use client";

import React, { useEffect, useRef, useState } from "react";
import studioPackage from "../../package.json";
import { UPDATE_GUIDE_URL, updateStatusMessage, type UpdateInfo } from "@/lib/update-status";
import { MemoryDialog, MemoryPanel, MemorySuggestion, type MemoryDraft } from "./CreatorMemories";
import type { CreatorMemory, ThreadSummary } from "@/lib/types";
import DirectorChat from "./DirectorChat";
import TurnDetails from "./TurnDetails";
import { renderFormattedText } from "./markdown";
import { memoryDraft as draftFrom } from "@/lib/creator-memory";
import { STRATEGY_THREAD } from "@/lib/threads";
import { BrandLogo, BrandMark } from "./BrandLogo";
import {
  Bell,
  Brain,
  Calendar,
  Check,
  CheckCircle2,
  FileText,
  Film,
  Flame,
  FolderOpen,
  LayoutDashboard,
  MessageCircle,
  Link2,
  Mail,
  Moon,
  Pencil,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@astryxdesign/core";
import {
  AgentAvatar,
  DirectorOrbitalAvatar,
  type StudioPersona,
} from "./AgentAvatar";
import VideoJobCard from "./VideoJobCard";
import ProjectExportBar from "./ProjectExportBar";
import PublishTab from "./PublishTab";
import ViralLabTab from "./ViralLabTab";
import ProactivePopup from "./ProactivePopup";
import OutreachInbox from "./OutreachInbox";
import ScriptsPanel, {
  extractScriptTitle,
  normalizeCardScripts,
} from "./ScriptsPanel";
import PluginsTab from "./PluginsTab";
import HomeDashboard from "./HomeDashboard";
import OnboardingWizard from "./OnboardingWizard";
import { FILES_ONLY_PROMPT, MAX_ATTACHMENT_BYTES, MAX_FILES_PER_MESSAGE, attachmentTypeError, type ChatFile } from "@/lib/attachment-types";
import { routeProjectChat } from "@/lib/chat-routing";
import { rebaseSettings, settingsPatch } from "@/lib/settings-patch";
import type {
  AgentRole,
  BrainFile,
  ChatMessage,
  ContentCard,
  CostLog,
  OutreachLead,
  ProactiveAlert,
  ProviderId,
  SavedScript,
  SettingsConfig,
  VideoJob,
} from "@/lib/types";

type UtilityView =
  | "talk"
  | "home"
  | "project"
  | "publish"
  | "plugins"
  | "viral"
  | "outreach"
  | "brain"
  | "settings";
type DeliverableTab = "roughcut" | "script" | "research";

interface DashboardState {
  cards: ContentCard[];
  leads: OutreachLead[];
  messages: ChatMessage[];
  costLogs: CostLog[];
  videoJobs?: VideoJob[];
  alerts?: ProactiveAlert[];
  activeChats?: Record<string, { cardId: string; role: AgentRole; startedAt: string }>;
  todaySpendUsd: number;
  monthSpendUsd: number;
  settings: SettingsConfig;
  memories?: CreatorMemory[];
  summaries?: ThreadSummary[];
  dismissedSuggestions?: string[];
  brainFiles: BrainFile[];
  skillFiles?: BrainFile[];
  personaFiles?: BrainFile[];
}

const AGENT_META: Record<AgentRole, { name: string; persona: StudioPersona }> = {
  chief: { name: "Director", persona: "director" },
  researcher: { name: "Scout", persona: "scout" },
  scriptwriter: { name: "Script", persona: "script" },
  editor: { name: "Cutter", persona: "cutter" },
  outreach: { name: "Outreach", persona: "thumbnail" },
};

const PROVIDER_MODELS: Record<
  ProviderId,
  { value: string; label: string }[]
> = {
  "claude-cli": [
    { value: "default", label: "Auto (Claude Pro Default)" },
    { value: "sonnet", label: "Claude Sonnet" },
    { value: "opus", label: "Claude Opus" },
    { value: "haiku", label: "Claude Haiku (Fast)" },
  ],
  "codex-cli": [
    { value: "default", label: "Auto (ChatGPT Plus Default)" },
  ],
  "antigravity-cli": [
    { value: "default", label: "Auto (Antigravity Default)" },
  ],
  openrouter: [
    { value: "anthropic/claude-sonnet-4", label: "Claude Sonnet 4" },
    { value: "x-ai/grok-3", label: "Grok 3" },
    { value: "x-ai/grok-3-mini", label: "Grok 3 Mini (Fast)" },
    { value: "google/gemini-2.5-pro", label: "Gemini 2.5 Pro" },
    { value: "google/gemini-2.5-flash", label: "Gemini 2.5 Flash (Fast)" },
    { value: "openai/gpt-4o", label: "GPT-4o" },
    { value: "openai/gpt-4o-mini", label: "GPT-4o Mini (Cheap)" },
    { value: "deepseek/deepseek-chat-v3-0324", label: "DeepSeek V3 (Cheap)" },
  ],
  grok: [
    { value: "grok-3", label: "Grok 3" },
    { value: "grok-3-mini", label: "Grok 3 Mini (Fast)" },
    { value: "grok-3-fast", label: "Grok 3 Fast" },
    { value: "grok-2-vision-1212", label: "Grok 2 Vision" },
  ],
  gemini: [
    { value: "gemini-2.5-flash", label: "Gemini 2.5 Flash (Free Tier)" },
    { value: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
  ],
  anthropic: [
    { value: "claude-opus-5-6", label: "Claude Opus 5.6 (Strongest)" },
    { value: "claude-sonnet-5-6", label: "Claude Sonnet 5.6" },
    { value: "claude-haiku-5-5", label: "Claude Haiku 5.5 (Cheap)" },
  ],
  openai: [
    { value: "gpt-4o", label: "GPT-4o" },
    { value: "gpt-4o-mini", label: "GPT-4o Mini (Cheap)" },
  ],
  ollama: [
    { value: "llama3.2", label: "Llama 3.2 (Local)" },
    { value: "qwen2.5", label: "Qwen 2.5 (Local)" },
    { value: "mistral", label: "Mistral (Local)" },
  ],
  demo: [{ value: "demo-mode", label: "Demo Preview ($0)" }],
};

function extractCleanScript(raw: string): string {
  const text = raw.trim();
  if (!text) return "";

  // 1. Explicit script fence if present
  const markerMatch = text.match(/<!--\s*SCRIPT_START\s*-->([\s\S]*?)<!--\s*SCRIPT_END\s*-->/i);
  if (markerMatch) return markerMatch[1].trim();

  // 2. Find a "## Script" / "### Script" / "**Script" section header
  const startRegex = /^(?:#{1,3}\s+(?:full\s+)?script\b.*|\*\*(?:full\s+)?script\b[^*\n]*\*\*.*)$/im;
  const startMatch = startRegex.exec(text);
  let slice = startMatch ? text.slice(startMatch.index) : text;

  // 3. Trim trailing non-script sections (filming notes, check questions, captions, etc.)
  const lines = slice.split("\n");
  const endSectionRegex =
    /^(?:#{1,3}\s+|\*\*)(?:record it|talking points|filming notes|production notes|shooting notes|before you|one check|quick check|notes\b|caption|captions|titles?\b|next steps|why this works|how to shoot|camera notes|b-roll checklist)/i;

  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    // Skip checking line 0 (the "## Script:" header itself)
    if (i > 2 && endSectionRegex.test(trimmed)) {
      break;
    }
    if (i > 4 && /^---+$/.test(trimmed)) {
      // Stop at a horizontal divider if what follows looks like meta/notes
      const nextNonEmpty = lines.slice(i + 1).find((l) => l.trim().length > 0)?.trim() || "";
      if (endSectionRegex.test(nextNonEmpty) || /^(?:want me to|let me know|tell me|once you)/i.test(nextNonEmpty)) {
        break;
      }
    }
    kept.push(lines[i]);
  }

  return kept.join("\n").trim();
}

function formatClock(iso?: string): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  const isToday = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return isToday
    ? `Today ${time}`
    : `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${time}`;
}

function formatDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec)) return "-";
  const mins = Math.floor(sec / 60);
  const secs = Math.floor(sec % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function CreatorDashboard() {
  const [data, setData] = useState<DashboardState | null>(null);
  const [view, setView] = useState<UtilityView>("talk");
  const [activeCardId, setActiveCardId] = useState<string>("");
  const [deliverableTab, setDeliverableTab] = useState<DeliverableTab>("roughcut");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  // Director prompt + attachments
  const [memoryDraft, setMemoryDraft] = useState<MemoryDraft | null>(null);
  const [strategyProjects, setStrategyProjects] = useState<Record<string, boolean>>({});
  // Reopen where the creator left off, with each project still in the mode they chose.
  const restored = useRef(false);
  useEffect(() => {
    try {
      const seen = JSON.parse(window.localStorage.getItem("nextdraft-place") ?? "{}");
      if (["talk", "home", "project"].includes(seen.view)) setView(seen.view);
      if (typeof seen.cardId === "string") setActiveCardId(seen.cardId);
      if (seen.strategy && typeof seen.strategy === "object") setStrategyProjects(seen.strategy);
    } catch {}
    restored.current = true;
  }, []);
  useEffect(() => {
    if (!restored.current || !data) return;
    try {
      window.localStorage.setItem("nextdraft-place", JSON.stringify({ view, cardId: activeCardId, strategy: strategyProjects }));
    } catch {}
  }, [view, activeCardId, strategyProjects, data]);
  const [prompt, setPrompt] = useState("");
  const [sending, setSending] = useState(false);
  const [workingPersona, setWorkingPersona] = useState<StudioPersona | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatFootagePaths, setChatFootagePaths] = useState<string[]>([]);
  const [chatReferencePath, setChatReferencePath] = useState("");
  const [chatReferenceUrl, setChatReferenceUrl] = useState("");
  const [showRefUrlInput, setShowRefUrlInput] = useState(false);
  const [chatPicking, setChatPicking] = useState<null | "files" | "folder" | "ref" | "documents">(null);
  // Files waiting to be sent. Each belongs to the project it was attached in.
  const [chatFiles, setChatFiles] = useState<(ChatFile & { cardId: string })[]>([]);
  const [uploadingFiles, setUploadingFiles] = useState(0);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [inspectorRevision, setInspectorRevision] = useState("");
  const [revisingInspector, setRevisingInspector] = useState(false);
  const [retryingCutter, setRetryingCutter] = useState(false);
  const [activeScriptFolder, setActiveScriptFolder] = useState("All");

  // Brain & Settings
  const [activeBrain, setActiveBrain] = useState("visual-style.md");
  const [activeBrainFolder, setActiveBrainFolder] = useState<"brain" | "skills" | "personas">("brain");
  const brainSelectionRef = useRef({ folder: activeBrainFolder, filename: activeBrain });
  brainSelectionRef.current = { folder: activeBrainFolder, filename: activeBrain };
  const brainLoadedRef = useRef(false);
  const [brainDraft, setBrainDraft] = useState("");
  const [savingBrain, setSavingBrain] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState<SettingsConfig | null>(null);
  // The server settings the draft was last synced with.
  const settingsBaseRef = useRef<SettingsConfig | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [cliStatus, setCliStatus] = useState<{
    claude: boolean;
    codex: boolean;
    codexModels?: { value: string; label: string }[];
    antigravity?: boolean;
    ffmpeg?: boolean;
    ytDlp?: boolean;
    whisper?: boolean;
    python3?: boolean;
    platform?: string;
  } | null>(null);
  const providerModels = {
    ...PROVIDER_MODELS,
    "codex-cli": [
      ...PROVIDER_MODELS["codex-cli"],
      ...(cliStatus?.codexModels ?? []),
    ],
  };
  const [checkingInbox, setCheckingInbox] = useState(false);
  const [simulatingAlert, setSimulatingAlert] = useState(false);
  const [hiddenAlertIds, setHiddenAlertIds] = useState<string[]>([]);
  const [showSetupWizard, setShowSetupWizard] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [themeMode, setThemeMode] = useState<"light" | "dark">("light");
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const saved =
      typeof window !== "undefined"
        ? ((window.localStorage.getItem("nextdraft-theme") || window.localStorage.getItem("asklibz-theme")) as "light" | "dark" | null)
        : null;
    const initial = saved || "light";
    setThemeMode(initial);
    document.documentElement.setAttribute("data-theme", initial);
  }, []);

  const toggleThemeMode = () => {
    const next = themeMode === "light" ? "dark" : "light";
    setThemeMode(next);
    document.documentElement.setAttribute("data-theme", next);
    try {
      window.localStorage.setItem("nextdraft-theme", next);
    } catch {}
  };

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  const fetchState = async (options?: { syncDrafts?: boolean }) => {
    const res = await fetch("/api/state", { cache: "no-store" });
    if (!res.ok) return;
    const json = (await res.json()) as DashboardState;
    setData(json);
    // Keep unsaved edits, but pick up changes made on other screens (Plugins,
    // TikTok sign-in) so a later save here can't undo them.
    const base = settingsBaseRef.current;
    settingsBaseRef.current = json.settings;
    setSettingsDraft((prev) =>
      options?.syncDrafts || !prev || !base
        ? json.settings
        : rebaseSettings(base, prev, json.settings)
    );
    // Functional updater prevents stale polling closures from ever jumping
    // back to cards[0] while watching a video or working in another project.
    setActiveCardId((prev) => {
      if (prev && json.cards.some((c) => c.id === prev)) return prev;
      return json.cards[0]?.id || "";
    });
    // Load the editor once. A later refresh must not touch it, or a save could
    // write one file's text over another.
    if (options?.syncDrafts || !brainLoadedRef.current) {
      brainLoadedRef.current = true;
      const { folder, filename } = brainSelectionRef.current;
      const files =
        (folder === "skills" ? json.skillFiles : folder === "personas" ? json.personaFiles : json.brainFiles) || [];
      const file = files.find((f) => f.filename === filename) || files[0];
      if (file) {
        setActiveBrain(file.filename);
        setBrainDraft(file.content);
      }
    }
  };

  useEffect(() => {
    fetchState();
    fetch("/api/cli-status")
      .then((r) => r.json())
      .then((s) => setCliStatus(s))
      .catch(() => {});
    const controller = new AbortController();
    const refreshRelease = async () => {
      const info = await checkForUpdates(controller.signal);
      if (!controller.signal.aborted) {
        setUpdateInfo(previous => previous?.status === "queued" || previous?.status === "installed" ? previous : info);
      }
    };
    void refreshRelease();
    const interval = window.setInterval(() => void refreshRelease(), 6 * 60 * 60 * 1000);
    return () => {
      window.clearInterval(interval);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function checkForUpdates(signal?: AbortSignal): Promise<UpdateInfo> {
    try {
      const res = await fetch("/api/update", { cache: "no-store", signal });
      if (!res.ok) return { status: "error" };
      const info = (await res.json()) as UpdateInfo;
      return info?.status ? info : { status: "error" };
    } catch {
      return { status: "error" };
    }
  }

  const handleCheckForUpdates = async () => {
    setCheckingUpdate(true);
    try {
      const info = await checkForUpdates();
      setUpdateInfo(info);
      showToast(updateStatusMessage(info));
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (installingUpdate || updateInfo?.status !== "available" || !updateInfo.remoteFullSha) return;
    if (hasRunningVideoJob || hasActiveChat) {
      showToast("Wait for active edits and conversations to finish before updating.");
      return;
    }
    const files = updateInfo.changedFiles ?? [];
    const summary =
      `Install ${updateInfo.releaseTag} (${updateInfo.remoteSha})` +
      (updateInfo.latestMessage ? ` (${updateInfo.latestMessage})` : "") +
      `?\n\n${updateInfo.commitCount ?? "?"} commit(s), ${files.length}${files.length === 200 ? "+" : ""} file(s) changed` +
      (files.length ? `:\n${files.slice(0, 15).join("\n")}${files.length > 15 ? "\n…" : ""}` : ".") +
      (updateInfo.compareUrl ? `\n\nFull diff: ${updateInfo.compareUrl}` : "") +
      "\n\nSave your work first. Restart Nextdraft after installation.";
    if (!window.confirm(summary)) return;
    setInstallingUpdate(true);
    try {
      const res = await fetch("/api/update", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedSha: updateInfo.remoteFullSha }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Update failed");
      setUpdateInfo({ status: json.queued ? "queued" : "installed", localSha: json.localSha, releaseTag: updateInfo.releaseTag });
      showToast(json.message || "Update installed. Restart Nextdraft.");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Update failed");
    } finally {
      setInstallingUpdate(false);
    }
  };

  const hasRunningVideoJob = Boolean(
    data?.videoJobs?.some((j) => j.status === "running")
  );
  const hasActiveChat = Boolean(
    data?.activeChats && Object.keys(data.activeChats).length > 0
  );

  useEffect(() => {
    const ms = hasRunningVideoJob || hasActiveChat || sending ? 2000 : 15000;
    const interval = setInterval(() => {
      fetchState();
    }, ms);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasRunningVideoJob, hasActiveChat, sending]);

  const handleCheckProactiveNow = async () => {
    setCheckingInbox(true);
    try {
      const res = await fetch("/api/proactive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "check-now" }),
      });
      const json = await res.json();
      await fetchState();
      if (json.error) {
        showToast(json.error);
      } else {
        showToast(
          `Checked ${json.checkedEmails || 0} unread email(s) · ${
            json.newAlerts?.length || 0
          } new alert(s)`
        );
      }
    } finally {
      setCheckingInbox(false);
    }
  };

  const handleSimulateBrandAlert = async () => {
    setSimulatingAlert(true);
    try {
      const res = await fetch("/api/proactive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "simulate" }),
      });
      if (res.ok) {
        setHiddenAlertIds([]);
        await fetchState();
        showToast("Simulated brand deal alert sent.");
      }
    } finally {
      setSimulatingAlert(false);
    }
  };

  const getAgentName = (role: AgentRole): string =>
    data?.settings.customAgents?.[role]?.name?.trim() || AGENT_META[role].name;

  const activeCard =
    data?.cards.find((c) => c.id === activeCardId) || data?.cards[0] || null;

  const strategyMode = Boolean(activeCard && strategyProjects[activeCard.id]);
  // Strictly scope messages to the active Project (matched by cardId or by linked videoJobId)
  const projectJobIds = new Set(
    (data?.videoJobs || [])
      .filter((j) => activeCard && j.cardId === activeCard.id)
      .map((j) => j.id)
  );
  const projectMessages = (data?.messages || []).filter((m) => {
    if (!activeCard) return false;
    if (m.cardId) return m.cardId === activeCard.id;
    if (m.videoJobId && projectJobIds.has(m.videoJobId)) return true;
    return false;
  });

  // Instant jump to the bottom whenever entering a project or switching chats
  useEffect(() => {
    if (view !== "project") return;
    const raf = requestAnimationFrame(() => {
      chatEndRef.current?.scrollIntoView({ behavior: "auto" });
    });
    return () => cancelAnimationFrame(raf);
  }, [view, activeCard?.id]);

  // Smooth scroll when a new message arrives inside the open chat
  useEffect(() => {
    if (view !== "project") return;
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [projectMessages.length]);

  const handleCreateProject = async () => {
    const num = (data?.cards.length || 0) + 1;
    const res = await fetch("/api/cards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: `Project ${num}`,
        stage: "idea",
      }),
    });
    if (res.ok) {
      const { card } = await res.json();
      await fetchState();
      setActiveCardId(card.id);
      setView("project");
      setDeliverableTab("roughcut");
      setRenamingId(card.id);
      setRenameDraft(card.title);
      showToast(`Created ${card.title}`);
    }
  };

  const handleCommitRename = async (cardId: string) => {
    const clean = renameDraft.trim();
    setRenamingId(null);
    if (!clean) return;
    await fetch("/api/cards", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: cardId, title: clean }),
    });
    await fetchState();
  };

  const handleDeleteProject = async (cardId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    await fetch(`/api/cards?id=${encodeURIComponent(cardId)}`, {
      method: "DELETE",
    });
    if (activeCardId === cardId) setActiveCardId("");
    await fetchState();
    showToast("Project removed");
  };

  const handleChatPick = async (mode: "files" | "folder" | "ref") => {
    setChatPicking(mode);
    try {
      const res = await fetch("/api/video/pick-local", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: mode === "ref" ? "file" : mode,
          promptText:
            mode === "folder"
              ? "Link a footage folder"
              : mode === "ref"
              ? "Pick a reference video to match style from"
              : "Attach video clip(s)",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "File picker failed");
      if (json.canceled) return;
      if (mode === "ref" && json.filePath) {
        setChatReferencePath(json.filePath);
        showToast("Attached reference video");
      } else if (Array.isArray(json.paths) && json.paths.length > 0) {
        setChatFootagePaths((prev) => Array.from(new Set([...prev, ...json.paths])));
        showToast(`Attached ${json.paths.length} item(s)`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not open the file picker");
    } finally {
      setChatPicking(null);
    }
  };

  // `requests` build one upload each: a picked path, or a dropped or pasted file.
  const attachFiles = async (cardId: string, requests: { query: string; init: RequestInit }[]) => {
    const room = MAX_FILES_PER_MESSAGE - chatFiles.filter((f) => f.cardId === cardId).length;
    if (requests.length > room) showToast(`Attach up to ${MAX_FILES_PER_MESSAGE} files per message`);
    const batch = requests.slice(0, Math.max(0, room));
    if (!batch.length) return;
    setChatError(null);
    setUploadingFiles((n) => n + batch.length);
    for (const { query, init } of batch) {
      try {
        const res = await fetch(`/api/chat/attachments?cardId=${encodeURIComponent(cardId)}&${query}`, { method: "POST", ...init });
        const json = (await res.json()) as { file?: ChatFile; error?: string };
        if (!res.ok || !json.file) throw new Error(json.error || "Could not attach that file");
        const file = json.file;
        setChatFiles((prev) => [...prev, { ...file, cardId }]);
      } catch (err) {
        setChatError(err instanceof Error ? err.message : "Could not attach that file");
      } finally {
        setUploadingFiles((n) => n - 1);
      }
    }
  };

  const handlePickDocuments = async () => {
    if (!activeCard) return;
    const cardId = activeCard.id;
    setChatPicking("documents");
    let paths: string[] = [];
    try {
      const res = await fetch("/api/video/pick-local", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "documents", promptText: "Attach images or documents" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "File picker failed");
      if (!json.canceled && Array.isArray(json.paths)) paths = json.paths;
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not open the file picker");
    } finally {
      setChatPicking(null);
    }
    await attachFiles(cardId, paths.map((path) => ({
      query: "source=picker",
      init: { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path }) },
    })));
  };

  const attachBrowserFiles = (files: File[]) => {
    if (!activeCard) return;
    const problem = files
      .map((f) => attachmentTypeError(f.name) || (f.size > MAX_ATTACHMENT_BYTES ? `"${f.name}" is larger than 25 MB.` : null))
      .find(Boolean);
    if (problem) setChatError(problem);
    const ok = files.filter((f) => !attachmentTypeError(f.name) && f.size <= MAX_ATTACHMENT_BYTES);
    if (ok.length && !problem) {
      void attachFiles(activeCard.id, ok.map((file) => ({
        query: `filename=${encodeURIComponent(file.name)}`,
        init: { headers: { "Content-Type": "application/octet-stream" }, body: file },
      })));
    }
  };

  const removeChatFile = (file: ChatFile & { cardId: string }) => {
    setChatFiles((prev) => prev.filter((f) => f.id !== file.id));
    fetch(`/api/chat/attachments?cardId=${encodeURIComponent(file.cardId)}&id=${file.id}`, { method: "DELETE" }).catch(() => {});
  };

  const handleSendToDirector = async (customPrompt?: string) => {
    const files = customPrompt ? [] : chatFiles.filter((f) => f.cardId === activeCard?.id);
    const text = (customPrompt ?? prompt).trim() || (files.length ? FILES_ONLY_PROMPT : "");
    if (!text || sending || uploadingFiles > 0 || !activeCard) return;

    const attachmentsPayload =
      !customPrompt &&
      (chatFootagePaths.length > 0 || chatReferencePath || chatReferenceUrl.trim() || files.length > 0)
        ? {
            footagePaths: chatFootagePaths.length ? chatFootagePaths : undefined,
            referencePath: chatReferencePath || undefined,
            referenceUrl: chatReferenceUrl.trim() || undefined,
            files: files.length ? files.map(({ id, name, kind }) => ({ id, name, kind })) : undefined,
          }
        : undefined;

    const intent = routeProjectChat({
      strategyMode,
      prompt: text,
      hasProjectVideo: Boolean(data?.videoJobs?.some((job) => job.cardId === activeCard.id)),
      hasFootage: Boolean(attachmentsPayload?.footagePaths?.length),
      hasReference: Boolean(attachmentsPayload?.referencePath || attachmentsPayload?.referenceUrl),
      hasFiles: files.length > 0,
    });
    const optimisticId = `optimistic-${Date.now()}`;
    setSending(true);
    setWorkingPersona(AGENT_META[intent.role].persona);
    setChatError(null);
    if (!customPrompt) setPrompt("");

    if (attachmentsPayload) {
      setChatFootagePaths([]);
      setChatReferencePath("");
      setChatReferenceUrl("");
      setShowRefUrlInput(false);
      setChatFiles((prev) => prev.filter((f) => !files.includes(f)));
    }

    // Auto-name brand-new generic "Project N" cards from the first prompt
    if (/^Project \d+$/i.test(activeCard.title) && text.length > 4) {
      const subject = text === FILES_ONLY_PROMPT && files.length ? files[0].name : text;
      const smartTitle = subject.length > 44 ? `${subject.slice(0, 41)}...` : subject;
      fetch("/api/cards", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: activeCard.id, title: smartTitle }),
      }).catch(() => {});
    }

    // Show user message immediately inside this project
    setData((prev) =>
      prev
        ? {
            ...prev,
            messages: [
              ...prev.messages,
              {
                id: optimisticId,
                cardId: activeCard.id,
                sender: "user",
                content: text,
                attachments: attachmentsPayload,
                createdAt: new Date().toISOString(),
              },
            ],
          }
        : prev
    );

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: text,
          role: "chief",
          strategyMode,
          cardId: activeCard.id,
          attachments: attachmentsPayload,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setChatError(json.error || "Director request failed");
        // Refused before anything was sent: give the message back to edit.
        if ([400, 404, 409].includes(res.status) && !customPrompt) {
          setPrompt(prompt);
          setChatFiles((prev) => [...files, ...prev]);
          setChatFootagePaths(attachmentsPayload?.footagePaths ?? []);
          setChatReferencePath(attachmentsPayload?.referencePath ?? "");
          setChatReferenceUrl(attachmentsPayload?.referenceUrl ?? "");
          setShowRefUrlInput(Boolean(attachmentsPayload?.referenceUrl));
          setData((prev) => prev && {
            ...prev,
            messages: prev.messages.filter((message) => message.id !== optimisticId),
          });
        }
      } else {
        if (json.videoJob) {
          setDeliverableTab("roughcut");
          showToast("Cutter started working on your video");
        }
        await fetchState();
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Network error");
    } finally {
      setSending(false);
      setWorkingPersona(null);
    }
  };

  const handleSaveScripts = async (
    nextScripts: SavedScript[],
    nextFolders: string[],
    toastMsg?: string
  ) => {
    if (!activeCard) return;
    const latestContent = nextScripts[0]?.content || "";
    const payload: Record<string, unknown> = {
      id: activeCard.id,
      scripts: nextScripts,
      scriptFolders: nextFolders,
      script: latestContent,
    };
    if (latestContent.trim() && activeCard.stage === "idea") {
      payload.stage = "scripting";
    }
    const res = await fetch("/api/cards", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      await fetchState();
      if (toastMsg) showToast(toastMsg);
    }
  };

  const handleMoveScriptToProject = async (
    script: SavedScript,
    targetCardId: string
  ) => {
    if (!activeCard || !data || targetCardId === activeCard.id) return;
    const targetCard = data.cards.find((c) => c.id === targetCardId);
    if (!targetCard) return;

    const sourceRemaining = normalizeCardScripts(activeCard).filter(
      (s) => s.id !== script.id
    );
    const targetExisting = normalizeCardScripts(targetCard);
    const moved: SavedScript = {
      ...script,
      updatedAt: new Date().toISOString(),
    };
    const targetNext = [moved, ...targetExisting];
    const targetFolders = Array.from(
      new Set(["Main", ...(targetCard.scriptFolders || []), moved.folder || "Main"])
    );

    await Promise.all([
      fetch("/api/cards", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: activeCard.id,
          scripts: sourceRemaining,
          script: sourceRemaining[0]?.content || "",
        }),
      }),
      fetch("/api/cards", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: targetCard.id,
          scripts: targetNext,
          scriptFolders: targetFolders,
          script: targetNext[0]?.content || "",
        }),
      }),
    ]);
    await fetchState();
    showToast(`Moved script to "${targetCard.title}"`);
  };

  const handleConfirmDeliverable = async (
    field: "script" | "researchNotes",
    content: string
  ) => {
    if (!activeCard) return;
    if (field === "script" && content.trim()) {
      const existing = normalizeCardScripts(activeCard);
      const alreadySaved = existing.some(
        (s) => s.content.trim() === content.trim()
      );
      if (alreadySaved) {
        setDeliverableTab("script");
        showToast("Already saved in Scripts");
        return;
      }
      const targetFolder =
        activeScriptFolder === "All" ? "Main" : activeScriptFolder;
      const now = new Date().toISOString();
      const newScript: SavedScript = {
        id: `scr-${Date.now().toString(36)}`,
        title: extractScriptTitle(content, activeCard.title),
        folder: targetFolder,
        content,
        createdAt: now,
        updatedAt: now,
      };
      const nextScripts = [newScript, ...existing];
      const nextFolders = Array.from(
        new Set(["Main", ...(activeCard.scriptFolders || []), targetFolder])
      );
      setDeliverableTab("script");
      await handleSaveScripts(
        nextScripts,
        nextFolders,
        `Saved to Scripts (${targetFolder})`
      );
      return;
    }

    const payload: Record<string, unknown> = {
      id: activeCard.id,
      [field]: content,
    };
    const res = await fetch("/api/cards", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      await fetchState();
      if (content.trim()) {
        setDeliverableTab("research");
        showToast("Saved to Research tab");
      } else {
        showToast("Cleared Research tab");
      }
    }
  };

  const handleRevealInFinder = async (targetPath: string) => {
    const res = await fetch("/api/video/pick-local", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reveal", path: targetPath }),
    });
    showToast(res.ok ? "Opened in your file manager" : "Path not found");
  };

  const handleInspectorRevise = async (job: VideoJob) => {
    if (!inspectorRevision.trim() || revisingInspector) return;
    setRevisingInspector(true);
    try {
      const res = await fetch("/api/video-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "revise",
          jobId: job.id,
          cardId: activeCard?.id,
          prompt: inspectorRevision.trim(),
          postToChat: true,
        }),
      });
      if (res.ok) {
        setInspectorRevision("");
        await fetchState();
        showToast(`Cutter started v${(job.version || 1) + 1} revision`);
      } else {
        const j = await res.json();
        showToast(j.error || "Could not start revision");
      }
    } finally {
      setRevisingInspector(false);
    }
  };

  /** For when Director answered something that was meant as an edit. */
  const handleSendToCutter = async (text: string) => {
    if (!activeCard || !projectJob) return;
    if (!window.confirm(`Start a new cut with this change?\n\n${text.slice(0, 400)}`)) return;
    const res = await fetch("/api/video-jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "revise", jobId: projectJob.id, cardId: activeCard.id, prompt: text, postToChat: true }),
    });
    const body = await res.json().catch(() => ({}));
    showToast(res.ok ? "Cutter started the change" : body.error || "Could not start the change");
    await fetchState();
  };

  const handleRetryCutter = async (job: VideoJob) => {
    setRetryingCutter(true);
    try {
      const res = await fetch("/api/video-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retry", jobId: job.id, cardId: activeCard?.id }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Could not retry the edit.");
      await fetchState();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not retry the edit.");
    } finally {
      setRetryingCutter(false);
    }
  };

  const handleUpdateLeadStatus = async (
    lead: OutreachLead,
    status: OutreachLead["status"]
  ) => {
    await fetch("/api/leads", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: lead.id, status }),
    });
    await fetchState();
    showToast(`Marked ${lead.brand} as ${status}`);
  };

  const handleDeleteLead = async (id: string) => {
    await fetch(`/api/leads?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    await fetchState();
  };

  const handleSaveBrain = async () => {
    setSavingBrain(true);
    const res = await fetch("/api/brain", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filename: activeBrain,
        content: brainDraft,
        folder: activeBrainFolder,
      }),
    });
    setSavingBrain(false);
    if (res.ok) {
      await fetchState();
      showToast(`Saved ${activeBrain}`);
    }
  };

  const handleSaveSettings = async () => {
    if (!settingsDraft) return;
    setSavingSettings(true);
    const res = await fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settingsPatch(settingsBaseRef.current ?? settingsDraft, settingsDraft)),
    });
    setSavingSettings(false);
    if (res.ok) {
      await fetchState({ syncDrafts: true });
      showToast("Settings saved");
    }
  };

  const handleApplyRoutingPreset = async (
    preset: "claude" | "codex" | "antigravity" | "openrouter" | "grok" | "mixed"
  ) => {
    if (!settingsDraft) return;
    const roleModels: SettingsConfig["roleModels"] =
      preset === "claude"
        ? {
            chief: { provider: "claude-cli", model: "sonnet" },
            researcher: { provider: "claude-cli", model: "haiku" },
            scriptwriter: { provider: "claude-cli", model: "sonnet" },
            outreach: { provider: "claude-cli", model: "sonnet" },
            editor: { provider: "claude-cli", model: "opus" },
          }
        : preset === "codex"
        ? {
            chief: { provider: "codex-cli", model: "default" },
            researcher: { provider: "codex-cli", model: "default" },
            scriptwriter: { provider: "codex-cli", model: "default" },
            outreach: { provider: "codex-cli", model: "default" },
            editor: { provider: "codex-cli", model: "default" },
          }
        : preset === "antigravity"
        ? {
            chief: { provider: "antigravity-cli", model: "default" },
            researcher: { provider: "antigravity-cli", model: "default" },
            scriptwriter: { provider: "antigravity-cli", model: "default" },
            outreach: { provider: "antigravity-cli", model: "default" },
            editor: { provider: "antigravity-cli", model: "default" },
          }
        : preset === "openrouter"
        ? {
            chief: { provider: "openrouter", model: "anthropic/claude-sonnet-4" },
            researcher: { provider: "openrouter", model: "google/gemini-2.5-flash" },
            scriptwriter: { provider: "openrouter", model: "anthropic/claude-sonnet-4" },
            outreach: { provider: "openrouter", model: "google/gemini-2.5-flash" },
            editor: { provider: "openrouter", model: "anthropic/claude-sonnet-4" },
          }
        : preset === "grok"
        ? {
            chief: { provider: "grok", model: "grok-3" },
            researcher: { provider: "grok", model: "grok-3-mini" },
            scriptwriter: { provider: "grok", model: "grok-3" },
            outreach: { provider: "grok", model: "grok-3-mini" },
            editor: { provider: "grok", model: "grok-3" },
          }
        : {
            chief: { provider: "codex-cli", model: "default" },
            researcher: { provider: "codex-cli", model: "default" },
            scriptwriter: { provider: "claude-cli", model: "sonnet" },
            outreach: { provider: "claude-cli", model: "sonnet" },
            editor: { provider: "claude-cli", model: "opus" },
          };
    const next = { ...settingsDraft, roleModels };
    setSettingsDraft(next);
    setSavingSettings(true);
    const res = await fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settingsPatch(settingsBaseRef.current ?? settingsDraft, next)),
    });
    setSavingSettings(false);
    if (res.ok) {
      await fetchState({ syncDrafts: true });
      const labels = {
        claude: "All agents set to Claude Pro",
        codex: "All agents set to ChatGPT Plus",
        antigravity: "All agents set to Antigravity CLI",
        openrouter: "All agents set to OpenRouter",
        grok: "All agents set to Grok (xAI)",
        mixed: "Mixed routing restored",
      };
      showToast(labels[preset]);
    }
  };

  if (!data || !settingsDraft) {
    return (
      <div className="flex h-screen items-center justify-center bg-[var(--color-background-body)] text-primary">
        <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> Loading Nextdraft...
      </div>
    );
  }

  const jobs = data.videoJobs || [];
  const projectJob = activeCard
    ? jobs.find((j) => j.cardId === activeCard.id) || null
    : null;
  const cutterRunning = projectJob?.status === "running";
  const serverActiveChat = activeCard
    ? data.activeChats?.[activeCard.id]
    : undefined;
  const isThinking = sending || Boolean(serverActiveChat);
  const liveWorkingPersona: StudioPersona | null = sending
    ? workingPersona
    : serverActiveChat
    ? AGENT_META[serverActiveChat.role].persona
    : null;
  const anyAgentWorking = isThinking || cutterRunning;

  // Live status of each agent in the single team strip (NO duplicates!)
  const teamStatus: {
    persona: StudioPersona;
    name: string;
    working: boolean;
    done: boolean;
    activity: string;
    tab?: DeliverableTab;
    openPublish?: boolean;
  }[] = [
    {
      persona: "scout",
      name: getAgentName("researcher"),
      working: isThinking && liveWorkingPersona === "scout",
      done: Boolean(activeCard?.researchNotes?.trim()),
      activity:
        isThinking && liveWorkingPersona === "scout"
          ? "Searching live YouTube..."
          : activeCard?.researchNotes
          ? "Research ready"
          : "Idle",
      tab: "research",
    },
    {
      persona: "script",
      name: getAgentName("scriptwriter"),
      working: isThinking && liveWorkingPersona === "script",
      done: Boolean(activeCard?.script?.trim()),
      activity:
        isThinking && liveWorkingPersona === "script"
          ? "Writing in your voice..."
          : activeCard?.script
          ? "Script ready"
          : "Idle",
      tab: "script",
    },
    {
      persona: "cutter",
      name: getAgentName("editor"),
      working: cutterRunning || (isThinking && liveWorkingPersona === "cutter"),
      done: Boolean(
        !cutterRunning &&
          (projectJob?.outputVideoPath || activeCard?.renderedVideoPath)
      ),
      activity: cutterRunning
        ? `Rendering v${projectJob?.version || 1}...`
        : isThinking && liveWorkingPersona === "cutter"
        ? "Launching edit..."
        : projectJob?.outputVideoPath || activeCard?.renderedVideoPath
        ? "Cut ready"
        : "Idle",
      tab: "roughcut",
    },
    {
      persona: "publisher",
      name: "Publisher",
      working: false,
      done: Boolean(activeCard?.stage === "scheduled" || activeCard?.scheduledFor),
      activity:
        activeCard?.stage === "scheduled" ? "Scheduled" : "Standing by",
      openPublish: true,
    },
  ];

  // Clear plain-English live activity banner headline
  const liveHeadline = cutterRunning
    ? `Cutter is working on v${projectJob?.version || 1}`
    : isThinking
    ? `${
        liveWorkingPersona === "scout"
          ? "Scout is researching live trends..."
          : liveWorkingPersona === "script"
          ? "Script is writing in your voice..."
          : liveWorkingPersona === "cutter"
          ? "Cutter is starting your video edit..."
          : liveWorkingPersona === "thumbnail"
          ? "Outreach is working on your brand deal plan..."
          : "Director is thinking..."
      }`
    : projectJob?.status === "failed"
    ? "Cutter stopped before finishing the edit."
    : projectJob?.outputVideoPath || activeCard?.renderedVideoPath
    ? "The rough cut is ready for review."
    : activeCard?.script
    ? "Script confirmed. Attach footage to edit."
    : "Ready for your next prompt.";

  const liveSubtext = cutterRunning
    ? projectJob?.logs[projectJob.logs.length - 1]?.message ||
      "Rendering with Cutter..."
    : isThinking
    ? "Working..."
    : "";

  const activePreviewPath =
    projectJob?.outputVideoPath ||
    activeCard?.renderedVideoPath ||
    activeCard?.footagePath ||
    "";
  const activePreviewUrl = activePreviewPath
    ? `/api/media/stream?path=${encodeURIComponent(
        activePreviewPath
      )}&v=${encodeURIComponent(
        projectJob?.updatedAt || activeCard?.updatedAt || ""
      )}`
    : null;

  const draftLeadsCount = data.leads.filter((l) => l.status === "draft").length;
  const unreadAlerts = (data.alerts || []).filter((a) => a.status === "unread");
  const activePopupAlert =
    unreadAlerts.find((a) => !hiddenAlertIds.includes(a.id)) || null;
  const gmailConfigured = Boolean(
    data.settings.proactive?.gmailAddress &&
      data.settings.proactive?.gmailAppPassword
  );

  return (
    <div className="flex h-screen flex-col overflow-hidden surface-app">
      {memoryDraft && <MemoryDialog draft={memoryDraft} notes={data.memories ?? []} cards={data.cards} messages={data.messages} close={()=>setMemoryDraft(null)} refresh={fetchState}/>}
      {/* ULTRA-CLEAN TOP HUD BAR */}
      <header className="hud-top-beam z-20 flex h-14 shrink-0 items-center justify-between bg-[var(--color-background-surface)] px-5 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-3.5">
          <button
            onClick={() => setView("home")}
            className="flex shrink-0 items-center gap-2.5"
          >
            {!data.settings.profile?.studioName ||
            data.settings.profile.studioName === "Nextdraft" ? (
              <BrandLogo className="h-[22px] w-auto text-primary" />
            ) : (
              <>
                <BrandMark className="h-6 w-6" />
                <span className="text-[15px] font-semibold tracking-tight text-primary">
                  {data.settings.profile.studioName}
                </span>
              </>
            )}
          </button>

          <span className="text-zinc-600">/</span>

          {view === "project" && activeCard ? (
            renamingId === activeCard.id ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleCommitRename(activeCard.id);
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  autoFocus
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onBlur={() => handleCommitRename(activeCard.id)}
                  className="w-60 rounded-md border border-[var(--color-border-emphasized)] bg-[var(--color-background-muted)] px-2 py-1 text-xs font-medium text-primary outline-none"
                />
              </form>
            ) : (
              <button
                onClick={() => {
                  setRenamingId(activeCard.id);
                  setRenameDraft(activeCard.title);
                }}
                title="Click to rename project"
                className="group flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-medium text-primary hover:bg-[var(--color-overlay-hover)]"
              >
                <span className="max-w-[300px] truncate">{activeCard.title}</span>
                <Pencil className="h-3 w-3 shrink-0 text-secondary opacity-0 transition group-hover:opacity-100" />
              </button>
            )
          ) : (
            <span className="text-xs font-medium capitalize text-primary">
              {view === "talk"
                ? "Director"
                : view === "home"
                ? "Dashboard"
                : view === "brain"
                ? "Brain & Skills"
                : view}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          {updateInfo?.status === "available" && (
            <button
              type="button"
              onClick={() => setView("settings")}
              className="rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-[var(--color-text-success)] transition hover:bg-emerald-500/25"
            >
              {updateInfo.releaseTag} available
            </button>
          )}
          <button
            type="button"
            onClick={toggleThemeMode}
            title={
              themeMode === "light"
                ? "Switch to Dark Mode"
                : "Switch to Light Mode"
            }
            className="surface-inset rounded-lg border p-1.5 text-secondary transition hover:text-primary"
          >
            {themeMode === "light" ? (
              <Moon className="h-4 w-4" />
            ) : (
              <Sun className="h-4 w-4" />
            )}
          </button>
          <button
            onClick={() => {
              if (unreadAlerts.length > 0) {
                setHiddenAlertIds([]);
              } else {
                setView("outreach");
              }
            }}
            title={
              unreadAlerts.length > 0
                ? `${unreadAlerts.length} unread brand alert(s)`
                : "Brand Deal Inbox"
            }
            className="relative rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] p-1.5 text-primary transition hover:border-[var(--color-border-emphasized)] hover:text-primary"
          >
            <Bell className="h-4 w-4" />
            {unreadAlerts.length > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-[10px] font-bold text-[#09090b] shadow-sm">
                {unreadAlerts.length}
              </span>
            )}
          </button>
          <div className="hidden items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2.5 py-1 font-mono text-[11px] sm:flex">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            <span className="text-primary">${data.todaySpendUsd.toFixed(4)}</span>
          </div>
          <Button
            label="New Project"
            variant="primary"
            size="sm"
            icon={<Plus className="h-3.5 w-3.5" />}
            onClick={handleCreateProject}
          />
        </div>
      </header>

      {/* BODY: CLEAN PROJECTS SIDEBAR + UNIFIED STUDIO */}
      <div className="flex flex-1 overflow-hidden">
        {/* LEFT SIDEBAR = PROJECTS ONLY (No duplicate agents!) */}
        <aside className="flex w-60 shrink-0 flex-col border-r border-[var(--color-border)] bg-[var(--color-background-surface)] px-3 py-4">
          <button
            type="button"
            onClick={() => setView("talk")}
            className={`mb-1 flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition ${
              view === "talk"
                ? "hud-panel-active text-primary"
                : "border border-transparent text-primary hover:bg-[var(--color-overlay-hover)] hover:text-primary"
            }`}
          >
            <MessageCircle className="h-4 w-4 text-[var(--color-text-warning)]" />
            <span>{getAgentName("chief")}</span>
          </button>
          <button
            type="button"
            onClick={() => setView("home")}
            className={`mb-3 flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition ${
              view === "home"
                ? "hud-panel-active text-primary"
                : "border border-transparent text-primary hover:bg-[var(--color-overlay-hover)] hover:text-primary"
            }`}
          >
            <LayoutDashboard className="h-4 w-4 text-[var(--color-text-warning)]" />
            <span>Dashboard</span>
          </button>

          <div className="mb-2.5 flex items-center justify-between px-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-secondary">
              Projects
            </span>
            <button
              onClick={handleCreateProject}
              title="New Project"
              className="rounded-md p-1 text-primary hover:bg-[var(--color-overlay-hover)]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex-1 space-y-1 overflow-y-auto pr-0.5">
            {data.cards.map((card) => {
              const cardJob = jobs.find((j) => j.cardId === card.id);
              const isRunning = cardJob?.status === "running";
              const isChatActive = Boolean(data.activeChats?.[card.id]);
              const isDone = Boolean(
                cardJob?.outputVideoPath || card.renderedVideoPath
              );
              const active = view === "project" && activeCard?.id === card.id;

              return (
                <div
                  key={card.id}
                  onClick={() => {
                    setActiveCardId(card.id);
                    setActiveScriptFolder("All");
                    setView("project");
                  }}
                  className={`group flex cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-2.5 text-left transition ${
                    active
                      ? "hud-panel-active text-primary"
                      : "border border-transparent text-secondary hover:bg-[var(--color-overlay-hover)] hover:text-primary"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        isRunning || isChatActive
                          ? "animate-ping bg-amber-400"
                          : isDone
                          ? "bg-emerald-400"
                          : card.script
                          ? "bg-amber-300"
                          : "bg-zinc-600"
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium">
                        {card.title}
                      </div>
                      <div className="text-[10px] text-secondary">
                        {isRunning
                          ? "Cutter rendering..."
                          : isChatActive
                          ? "Agent thinking..."
                          : isDone
                          ? "Rough cut ready"
                          : card.script
                          ? "Script confirmed"
                          : "New project"}
                      </div>
                    </div>
                  </div>
                  {data.cards.length > 1 && (
                    <button
                      onClick={(e) => handleDeleteProject(card.id, e)}
                      className="rounded p-1 text-zinc-600 opacity-0 transition hover:bg-red-500/10 hover:text-red-400 group-hover:opacity-100"
                      title="Delete project"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Minimal Bottom Utilities */}
          <div className="mt-3 space-y-1 border-t border-[var(--color-border)] pt-3 text-xs">
            {[
              { id: "publish" as UtilityView, label: "Publish", icon: Send },
              { id: "plugins" as UtilityView, label: "Plugins", icon: Plug },
              { id: "viral" as UtilityView, label: "Viral Lab", icon: Flame },
              {
                id: "outreach" as UtilityView,
                label: `Outreach${draftLeadsCount ? ` (${draftLeadsCount})` : ""}`,
                icon: Mail,
              },
              { id: "brain" as UtilityView, label: "Brain & Skills", icon: Brain },
              { id: "settings" as UtilityView, label: "Models", icon: Settings },
            ].map((item) => {
              const Icon = item.icon;
              const isAct = view === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setView(item.id)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 transition ${
                    isAct
                      ? "bg-[var(--color-background-muted)] text-primary"
                      : "text-secondary hover:bg-[var(--color-overlay-hover)] hover:text-primary"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center gap-2 px-1">
            <div className="hud-hatch h-2 w-12 rounded-sm opacity-70" />
            <div className="h-px flex-1 bg-gradient-to-r from-white/10 to-transparent" />
          </div>
        </aside>

        {/* MAIN WORKSPACE */}
        <main className="flex-1 overflow-hidden">
          {view === "talk" && (
            <div className="h-full p-5">
              <DirectorChat
                messages={data.messages.filter((m) => m.cardId === STRATEGY_THREAD)}
                notes={data.memories ?? []}
                dismissed={data.dismissedSuggestions ?? []}
                working={Boolean(data.activeChats?.[STRATEGY_THREAD])}
                describeAgent={(role) => ({ name: getAgentName(role), persona: AGENT_META[role].persona })}
                editMemory={setMemoryDraft}
                openMemory={() => setView("brain")}
                refresh={fetchState}
                onProject={(card) => {
                  setActiveCardId(card.id);
                  setDeliverableTab("roughcut");
                  setView("project");
                  showToast(`Started ${card.title}`);
                }}
              />
            </div>
          )}
          {view === "home" && (
            <HomeDashboard
              profile={
                data.settings.profile || {
                  creatorName: "Creator",
                  studioName: "Nextdraft",
                  initials: "AL",
                }
              }
              agentNames={{
                chief: getAgentName("chief"),
                researcher: getAgentName("researcher"),
                scriptwriter: getAgentName("scriptwriter"),
                editor: getAgentName("editor"),
                outreach: getAgentName("outreach"),
              }}
              cards={data.cards}
              videoJobs={jobs}
              alerts={data.alerts || []}
              leads={data.leads || []}
              activeRoles={Object.values(data.activeChats || {}).map((c) => c.role)}
              checkingInbox={checkingInbox}
              onOpenProject={(cardId, tab) => {
                setActiveCardId(cardId);
                if (tab === "publish") {
                  setView("publish");
                } else {
                  if (tab) setDeliverableTab(tab);
                  setView("project");
                }
              }}
              onCreateProject={handleCreateProject}
              onOpenPlugins={() => setView("plugins")}
              onOpenViralLab={() => setView("viral")}
              onOpenOutreach={() => setView("outreach")}
              onOpenAlerts={() => setHiddenAlertIds([])}
              onCheckGmail={handleCheckProactiveNow}
            />
          )}

          {/* ==========================================================
              PRIMARY VIEW: SIMPLE PROJECT STUDIO (DIRECTOR + DELIVERABLES)
             ========================================================== */}
          {view === "project" && activeCard && (
            <div className="grid h-full grid-cols-1 gap-4 p-4 xl:grid-cols-12">
              {/* CENTER: DIRECTOR HERO + SINGLE ANIMATED AGENT STRIP + PROJECT CHAT */}
              <div className="flex h-full min-h-0 flex-col gap-3.5 xl:col-span-8">
                {/* COMPACT HERO + LIVE ANIMATED AGENT TEAM */}
                <section className="hud-panel hud-grid relative shrink-0 rounded-2xl px-5 py-4">

                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                    <DirectorOrbitalAvatar
                      persona={
                        cutterRunning
                          ? "cutter"
                          : workingPersona || "director"
                      }
                      active={anyAgentWorking}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-semibold text-primary">
                          {getAgentName("chief")}
                        </span>
                        <span className="rounded border border-[var(--color-border)] bg-[var(--color-background-muted)] px-1.5 py-0.5 text-[10px] text-primary">
                          Head agent
                        </span>
                        {anyAgentWorking && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-primary">
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-300" />
                            Working live
                          </span>
                        )}
                      </div>
                      <h1 className="mt-1 truncate text-lg font-semibold text-primary">
                        {liveHeadline}
                      </h1>
                      {liveSubtext && (
                        <p className="mt-0.5 truncate text-xs text-secondary">
                          {liveSubtext}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* SINGLE LIVE AGENT TEAM STRIP (Animated icons when working!) */}
                  <div className="mt-3.5 grid grid-cols-2 gap-2 border-t border-[var(--color-border)] pt-3 sm:grid-cols-4">
                    {teamStatus.map((agent) => {
                      const isSelected = Boolean(agent.tab && deliverableTab === agent.tab);
                      return (
                        <button
                          key={agent.name}
                          onClick={() => {
                            if (agent.openPublish) {
                              setView("publish");
                            } else if (agent.tab) {
                              setDeliverableTab(agent.tab);
                            }
                          }}
                          className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
                            agent.working
                              ? "hud-panel-active"
                              : isSelected
                              ? "border border-[var(--color-border-emphasized)] bg-[var(--color-background-muted)]"
                              : "border border-[var(--color-border)] bg-[var(--color-background-muted)] hover:border-[var(--color-border)]"
                          }`}
                        >
                          <AgentAvatar
                            persona={agent.persona}
                            size={26}
                            working={agent.working}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
                              <span>{agent.name}</span>
                              {agent.done && !agent.working && (
                                <Check className="h-3 w-3 text-[var(--color-text-success)]" />
                              )}
                            </div>
                            <div
                              className={`truncate text-[10px] ${
                                agent.working
                                  ? "font-medium text-primary"
                                  : agent.done
                                  ? "text-[var(--color-text-success)]/80"
                                  : "text-secondary"
                              }`}
                            >
                              {agent.activity}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* PROJECT CHAT THREAD (Strictly scoped to this project!) */}
                <section className="hud-panel flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl"
                  onDragOver={(e) => {
                    if (!e.dataTransfer.types.includes("Files")) return;
                    e.preventDefault();
                    setDraggingFiles(true);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDraggingFiles(false);
                  }}
                  onDrop={(e) => {
                    if (!e.dataTransfer.types.includes("Files")) return;
                    e.preventDefault();
                    setDraggingFiles(false);
                    attachBrowserFiles(Array.from(e.dataTransfer.files));
                  }}
                >
                  <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-border)] px-4 py-2">
                    <div className="inline-flex rounded-lg bg-[var(--color-background-muted)] p-1">
                      {["Director", "Strategy"].map(mode => {
                        const selected = strategyMode === (mode === "Strategy");
                        return <button type="button" key={mode} aria-pressed={selected}
                          disabled={sending || !!chatPicking || Boolean(chatFootagePaths.length || chatReferencePath || chatReferenceUrl.trim())}
                          onClick={() => {
                            setShowRefUrlInput(false);
                            setStrategyProjects(prev => ({...prev, [activeCard.id]: mode === "Strategy"}));
                          }}
                          className={`rounded-md px-3 py-1 text-xs font-medium disabled:opacity-50 ${selected ? "bg-[var(--color-background-surface)] text-primary shadow-sm" : "text-secondary"}`}>{mode}</button>;
                      })}
                    </div>
                    {strategyMode && <span className="text-[11px] text-secondary">Discuss ideas without starting an edit.</span>}
                    <button type="button" className="ml-auto inline-flex items-center gap-1 text-[11px] text-secondary hover:text-primary" onClick={()=>setView("brain")}><Brain size={13}/> Memory · {data.memories?.filter((n) => !n.replacedBy).length ?? 0}</button>
                  </div>
                  {activeCard.strategyBrief && (
                    <details key={activeCard.id} open={projectMessages.length === 0} className="max-h-48 overflow-y-auto border-b border-[var(--color-border)] px-4 py-2 text-xs">
                      <summary className="cursor-pointer font-medium text-primary">Brief from your Director chat</summary>
                      <div className="mt-2 space-y-1 leading-relaxed text-secondary">{renderFormattedText(activeCard.strategyBrief.text)}</div>
                    </details>
                  )}
                  <div className="flex-1 space-y-4 overflow-y-auto p-4">
                    {projectMessages.length === 0 ? (
                      <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                        <AgentAvatar persona="director" size={44} />
                        <h2 className="mt-3 text-sm font-semibold text-primary">
                          {activeCard.title}
                        </h2>
                        <div className="mt-4 flex flex-wrap justify-center gap-2">
                          {(strategyMode ? [
                            "Which audience should I prioritise and why?",
                            "Challenge my positioning and give me three angles to test",
                          ] : [
                            "Research 3 viral Reel ideas for my niche right now",
                            "Write a punchy 45-second script in my voice",
                          ]).map((q) => (
                            <button
                              key={q}
                              onClick={() => handleSendToDirector(q)}
                              className="rounded-full border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-1.5 text-[11px] text-primary hover:border-[var(--color-border-emphasized)]"
                            >
                              {q}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      projectMessages.map((m) => {
                        const isUser = m.sender === "user";
                        const meta = !isUser
                          ? AGENT_META[m.sender as AgentRole]
                          : null;
                        const msgJob = m.videoJobId
                          ? jobs.find((j) => j.id === m.videoJobId)
                          : null;

                        return (
                          <div
                            key={m.id}
                            className={`flex flex-col ${
                              isUser ? "items-end" : "items-start"
                            }`}
                          >
                            {!isUser && meta && (
                              <div className="mb-1 flex items-center gap-2">
                                <AgentAvatar
                                  persona={meta.persona}
                                  size={18}
                                  working={msgJob?.status === "running"}
                                />
                                <span className="text-[11px] font-semibold text-primary">
                                  {getAgentName(m.sender as AgentRole)}
                                </span>
                                <span className="text-[10px] text-secondary">
                                  {formatClock(m.createdAt)}
                                </span>
                              </div>
                            )}
                            <div
                              className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                                isUser
                                  ? "bg-[var(--color-accent)] font-medium text-[var(--color-on-accent)]"
                                  : "border border-[var(--color-border)] bg-[var(--color-background-muted)] text-primary"
                              }`}
                            >
                              {isUser && m.attachments && (
                                <div className="mb-1.5 flex flex-wrap gap-1 text-[11px]">
                                  {(m.attachments.footagePaths || []).map((p) => (
                                    <span
                                      key={p}
                                      className="inline-flex items-center gap-1 rounded bg-black/20 px-1.5 py-0.5"
                                    >
                                      <Film className="h-3 w-3" />
                                      {p.replace(/\/+$/, "").split("/").pop()}
                                    </span>
                                  ))}
                                  {(m.attachments.files || []).map((f) => f.kind === "image" ? (
                                    <img
                                      key={f.id}
                                      src={`/api/chat/attachments?cardId=${encodeURIComponent(activeCard.id)}&id=${f.id}`}
                                      alt={f.name}
                                      title={f.name}
                                      className="max-h-40 max-w-full rounded-lg object-contain"
                                    />
                                  ) : (
                                    <span key={f.id} className="inline-flex items-center gap-1 rounded bg-black/20 px-1.5 py-0.5">
                                      <FileText className="h-3 w-3" /> {f.name}
                                    </span>
                                  ))}
                                  {m.attachments.referenceUrl && (
                                    <span className="inline-flex items-center gap-1 rounded bg-black/20 px-1.5 py-0.5">
                                      <Link2 className="h-3 w-3" /> Ref URL
                                    </span>
                                  )}
                                </div>
                              )}
                              {isUser ? m.content : renderFormattedText(m.content)}
                              {msgJob && (
                                <VideoJobCard
                                  job={msgJob}
                                  compact
                                  onRefresh={fetchState}
                                  onToast={showToast}
                                  onOpenPublish={() => setView("publish")}
                                />
                              )}
                              {!isUser && !msgJob && m.content.trim() && (() => {
                                const cleanedScript = extractCleanScript(m.content);
                                const savedList = normalizeCardScripts(activeCard);
                                const isConfirmedScript = savedList.some(
                                  (s) =>
                                    s.content.trim() === cleanedScript.trim() ||
                                    s.content.trim() === m.content.trim()
                                );
                                return (
                                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[var(--color-border)] pt-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleConfirmDeliverable("script", cleanedScript)
                                    }
                                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium transition ${
                                      isConfirmedScript
                                        ? "border-emerald-400/40 bg-emerald-500/15 text-[var(--color-text-success)]"
                                        : "border-[var(--color-border)] bg-[var(--color-background-muted)] text-primary hover:border-[var(--color-border-emphasized)] hover:text-primary"
                                    }`}
                                  >
                                    <Check className="h-2.5 w-2.5" />
                                    {isConfirmedScript
                                      ? "Saved in Scripts"
                                      : "Confirm as Script"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleConfirmDeliverable(
                                        "researchNotes",
                                        m.content
                                      )
                                    }
                                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium transition ${
                                      activeCard.researchNotes === m.content
                                        ? "border-[var(--color-border-emphasized)] bg-[var(--color-background-muted)] text-primary"
                                        : "border-[var(--color-border)] bg-[var(--color-background-muted)] text-primary hover:border-[var(--color-border-emphasized)] hover:text-primary"
                                    }`}
                                  >
                                    <Check className="h-2.5 w-2.5" />
                                    {activeCard.researchNotes === m.content
                                      ? "Saved to Research"
                                      : "Save to Research"}
                                  </button>
                                </div>
                                );
                              })()}
                            </div>
                            {isUser && m.cardId && !m.id.startsWith("optimistic-") && (
                              <MemorySuggestion message={m} notes={data.memories ?? []} dismissed={data.dismissedSuggestions ?? []} edit={setMemoryDraft} refresh={fetchState}/>
                            )}
                            {!msgJob && m.content.trim() && !m.id.startsWith("optimistic-") && (
                              <div className="mt-1 flex flex-wrap items-start gap-3 px-1">
                              <button type="button" className="inline-flex items-center gap-1 text-[10px] text-secondary hover:text-primary"
                                onClick={() => setMemoryDraft(data.memories?.find(n => n.sourceId === m.id) ?? draftFrom(m.content, m))}>
                                <Brain size={11}/>{data.memories?.some(n => n.sourceId === m.id) ? "Edit memory" : "Remember"}
                              </button>
                              {isUser && !strategyMode && projectJob?.outputVideoPath && !cutterRunning &&
                                m.id === projectMessages.findLast((x) => x.sender === "user")?.id && (
                                <button type="button" className="inline-flex items-center gap-1 text-[10px] text-secondary hover:text-primary"
                                  disabled={sending}
                                  onClick={() => handleSendToCutter(m.content)}>
                                  <Film size={11}/>Send to Cutter as a change
                                </button>
                              )}
                              <TurnDetails message={m}/>
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}

                    {isThinking && (
                      <div className="flex items-center gap-2.5 text-xs text-primary">
                        <AgentAvatar
                          persona={liveWorkingPersona || "director"}
                          size={22}
                          working
                        />
                        <span>
                          {liveWorkingPersona === "scout"
                            ? "Scout is pulling fresh YouTube outliers..."
                            : liveWorkingPersona === "script"
                            ? "Script is drafting in your voice..."
                            : liveWorkingPersona === "cutter"
                            ? "Handing off to Cutter..."
                            : liveWorkingPersona === "thumbnail"
                            ? "Outreach is crafting your brand deal plan..."
                            : "Director is coordinating your team..."}
                        </span>
                      </div>
                    )}

                    <div ref={chatEndRef} />
                  </div>

                  {/* DIRECTOR PROMPT BAR */}
                  <div className="border-t border-[var(--color-border)] bg-[var(--color-background-surface)] p-3">
                    {chatError && (
                      <div role="alert" className="mb-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-[var(--color-text-error)]">
                        {chatError}
                      </div>
                    )}
                    {(chatFootagePaths.length > 0 ||
                      chatReferencePath ||
                      chatReferenceUrl ||
                      uploadingFiles > 0 ||
                      chatFiles.some((f) => f.cardId === activeCard.id)) && (
                      <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                        {chatFiles.filter((f) => f.cardId === activeCard.id).map((f) => (
                          <span
                            key={f.id}
                            className="inline-flex max-w-[240px] items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2 py-0.5 text-primary"
                          >
                            {f.kind === "image" ? (
                              <img
                                src={`/api/chat/attachments?cardId=${encodeURIComponent(f.cardId)}&id=${f.id}`}
                                alt=""
                                className="h-6 w-6 rounded object-cover"
                              />
                            ) : (
                              <FileText className="h-3 w-3 shrink-0" />
                            )}
                            <span className="truncate" title={f.name}>{f.name}</span>
                            <button type="button" aria-label={`Remove ${f.name}`} onClick={() => removeChatFile(f)}>
                              <X className="h-3 w-3 hover:text-[var(--color-text-error)]" />
                            </button>
                          </span>
                        ))}
                        {uploadingFiles > 0 && (
                          <span className="inline-flex items-center gap-1 text-secondary">
                            <RefreshCw className="h-3 w-3 animate-spin" /> Reading file...
                          </span>
                        )}
                        {chatFootagePaths.map((p) => (
                          <span
                            key={p}
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2 py-0.5 text-primary"
                          >
                            {p.endsWith("/") ? (
                              <FolderOpen className="h-3 w-3 text-amber-300" />
                            ) : (
                              <Film className="h-3 w-3" />
                            )}
                            {p.replace(/\/+$/, "").split("/").pop()}
                            <button
                              onClick={() =>
                                setChatFootagePaths((prev) =>
                                  prev.filter((x) => x !== p)
                                )
                              }
                            >
                              <X className="h-3 w-3 hover:text-[var(--color-text-error)]" />
                            </button>
                          </span>
                        ))}
                        {chatReferencePath && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-pink-400/35 bg-pink-400/10 px-2 py-0.5 text-[var(--color-text-pink)]">
                            <Sparkles className="h-3 w-3" /> Ref:{" "}
                            {chatReferencePath.split("/").pop()}
                            <button onClick={() => setChatReferencePath("")}>
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        )}
                        {chatReferenceUrl && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-pink-400/35 bg-pink-400/10 px-2 py-0.5 text-[var(--color-text-pink)]">
                            <Link2 className="h-3 w-3" /> Ref URL
                            <button onClick={() => setChatReferenceUrl("")}>
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        )}
                      </div>
                    )}

                    {showRefUrlInput && (
                      <div className="mb-2 flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-background-body)] px-2.5 py-1.5">
                        <Link2 className="h-3.5 w-3.5 text-primary" />
                        <input
                          value={chatReferenceUrl}
                          onChange={(e) => setChatReferenceUrl(e.target.value)}
                          placeholder="Paste Instagram Reel / YouTube / TikTok reference link..."
                          className="flex-1 bg-transparent text-xs text-primary outline-none placeholder:text-secondary"
                        />
                        <button
                          onClick={() => setShowRefUrlInput(false)}
                          className="text-xs text-secondary hover:text-primary"
                        >
                          Done
                        </button>
                      </div>
                    )}

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleSendToDirector();
                      }}
                      className="flex items-center gap-2"
                    >
                      <textarea
                        rows={strategyMode ? 2 : 1}
                        aria-label={strategyMode ? "Strategy message" : "Director message"}
                        onKeyDown={e => {
                          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            void handleSendToDirector();
                          }
                        }}
                        value={prompt}
                        onChange={(e) => setPrompt(e.target.value)}
                        onPaste={(e) => {
                          const pasted = Array.from(e.clipboardData.files);
                          if (!pasted.length) return;
                          e.preventDefault();
                          attachBrowserFiles(pasted);
                        }}
                        placeholder={draggingFiles ? "Drop to attach..." : strategyMode ? "Talk through an idea or decision…" : "Message Director, or attach files or footage..."}
                        className="min-w-0 flex-1 resize-y bg-transparent px-1.5 py-1 text-sm text-primary outline-none placeholder:text-secondary"
                      />
                      <button
                        type="submit"
                        disabled={sending || uploadingFiles > 0 || (!prompt.trim() && !chatFiles.some((f) => f.cardId === activeCard.id))}
                        className="hud-cta inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-40"
                      >
                        <Send className="h-3.5 w-3.5" /> Send
                      </button>
                    </form>

                    <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-[var(--color-border)] pt-2">
                      <button
                        type="button"
                        onClick={handlePickDocuments}
                        disabled={chatPicking !== null}
                        title="Images, PDF, Word, TXT, MD or CSV for your agents to read. They are sent to your chosen AI."
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2 py-1 text-[11px] text-primary hover:border-[var(--color-border-emphasized)]"
                      >
                        <FileText className="h-3 w-3 text-primary" /> + File
                      </button>
                      {!strategyMode && <>
                      <button
                        type="button"
                        onClick={() => handleChatPick("files")}
                        disabled={chatPicking !== null}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2 py-1 text-[11px] text-primary hover:border-[var(--color-border-emphasized)]"
                      >
                        <Film className="h-3 w-3 text-primary" /> + Video
                      </button>
                      <button
                        type="button"
                        onClick={() => handleChatPick("folder")}
                        disabled={chatPicking !== null}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2 py-1 text-[11px] text-primary hover:border-[var(--color-border-emphasized)]"
                      >
                        <FolderOpen className="h-3 w-3 text-amber-300" /> + Folder
                      </button>
                      <button
                        type="button"
                        onClick={() => handleChatPick("ref")}
                        disabled={chatPicking !== null}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2 py-1 text-[11px] text-primary hover:border-[var(--color-border-emphasized)]"
                      >
                        <Sparkles className="h-3 w-3 text-[var(--color-text-pink)]" /> + Reference
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowRefUrlInput((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2 py-1 text-[11px] text-primary hover:border-[var(--color-border-emphasized)]"
                      >
                        <Link2 className="h-3 w-3 text-primary" /> + Ref URL
                      </button>
                      </>}
                    </div>
                  </div>
                </section>
              </div>

              {/* RIGHT: CLEAN PROJECT DELIVERABLES INSPECTOR */}
              <aside className="hud-panel flex h-full min-h-0 flex-col overflow-hidden rounded-2xl p-4 xl:col-span-4">
                {/* Simple 3-tab deliverable switcher */}
                <div className="mb-4 grid grid-cols-3 gap-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-1 text-[11px] font-medium">
                  {(
                    [
                      ["roughcut", "Video", Boolean(projectJob?.outputVideoPath || activeCard.renderedVideoPath)],
                      ["script", "Script", Boolean(activeCard.script)],
                      ["research", "Research", Boolean(activeCard.researchNotes)],
                    ] as [DeliverableTab, string, boolean][]
                  ).map(([id, label, hasItem]) => (
                    <button
                      key={id}
                      onClick={() => setDeliverableTab(id)}
                      className={`flex items-center justify-center gap-1 rounded-lg py-1.5 transition ${
                        deliverableTab === id
                          ? "bg-[var(--color-background-surface)] text-primary shadow-sm"
                          : "text-secondary hover:text-primary"
                      }`}
                    >
                      <span>{label}</span>
                      {hasItem && (
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      )}
                    </button>
                  ))}
                </div>

                {/* DELIVERABLE 1: VIDEO / ROUGH CUT */}
                {deliverableTab === "roughcut" && (
                  <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
                    <div className="flex items-center gap-3">
                      <AgentAvatar
                        persona="cutter"
                        size={34}
                        working={cutterRunning}
                      />
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-primary">
                          Rough cut
                        </h3>
                        <p className="truncate text-xs text-secondary">
                          {activeCard.title}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3.5 overflow-hidden rounded-xl border border-[var(--color-border)] bg-black">
                      {activePreviewUrl ? (
                        <video
                          key={activePreviewUrl}
                          src={`${activePreviewUrl}#t=0.5`}
                          preload="metadata"
                          controls
                          className="max-h-[290px] w-full object-contain"
                        />
                      ) : (
                        <div className="flex h-44 flex-col items-center justify-center px-4 text-center text-xs text-secondary">
                          <Film className="mb-2 h-6 w-6 text-primary/40" />
                          Attach a video in Director chat and Cutter will drop
                          the finished edit here.
                        </div>
                      )}
                    </div>

                    {cutterRunning && projectJob && (
                      <div className="mt-3 space-y-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3 font-mono text-[11px]">
                        <div className="mb-1 flex items-center justify-between text-[10px] uppercase tracking-wider text-primary">
                          <span className="flex items-center gap-1.5">
                            <RefreshCw className="h-3 w-3 animate-spin" /> Cutter
                            working (v{projectJob.version})
                          </span>
                        </div>
                        {projectJob.logs.slice(-4).map((l, i) => (
                          <div key={i} className="truncate text-primary">
                            › {l.message}
                          </div>
                        ))}
                      </div>
                    )}

                    {(projectJob?.status === "failed" || projectJob?.status === "canceled") && (
                      <div className="mt-3 space-y-2 text-xs">
                        {projectJob.error && (
                          <p className="text-[var(--color-text-error)]">{projectJob.error}</p>
                        )}
                        <button
                          type="button"
                          disabled={retryingCutter}
                          onClick={() => handleRetryCutter(projectJob)}
                          className="hud-cta rounded-lg px-3 py-1.5 text-xs disabled:opacity-40"
                        >
                          {retryingCutter ? "Retrying…" : "Retry edit"}
                        </button>
                      </div>
                    )}

                    <div className="mt-4 space-y-2 border-t border-[var(--color-border)] pt-3.5 text-xs">
                      <div className="flex justify-between">
                        <span className="text-[11px] uppercase tracking-wider text-secondary">
                          Version
                        </span>
                        <span className="text-primary">
                          {projectJob ? `v${projectJob.version}` : "-"}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[11px] uppercase tracking-wider text-secondary">
                          Duration
                        </span>
                        <span className="font-mono text-primary">
                          {formatDuration(
                            projectJob?.outputDurationSec ||
                              activeCard.videoMeta?.duration
                          )}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[11px] uppercase tracking-wider text-secondary">
                          Status
                        </span>
                        <span className="font-medium text-primary">
                          {cutterRunning
                            ? "Rendering live..."
                            : projectJob?.status === "failed"
                            ? "Failed"
                            : projectJob?.status === "canceled"
                            ? "Canceled"
                            : projectJob?.outputVideoPath ||
                              activeCard.renderedVideoPath
                            ? "Ready for review"
                            : "Waiting for footage"}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[11px] uppercase tracking-wider text-secondary">
                          Updated
                        </span>
                        <span className="text-primary">
                          {formatClock(
                            projectJob?.updatedAt || activeCard.updatedAt
                          )}
                        </span>
                      </div>
                    </div>

                    {projectJob && !cutterRunning && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleInspectorRevise(projectJob);
                        }}
                        className="mt-3.5 flex items-center gap-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-1.5"
                      >
                        <input
                          value={inspectorRevision}
                          onChange={(e) => setInspectorRevision(e.target.value)}
                          placeholder="Tweak cut or paste IG/YT ref URL..."
                          className="flex-1 bg-transparent px-2 py-1 text-xs text-primary outline-none placeholder:text-secondary"
                        />
                        <button
                          type="submit"
                          disabled={!inspectorRevision.trim() || revisingInspector}
                          className="rounded-lg bg-[var(--color-background-muted)] px-2.5 py-1 text-[11px] font-semibold text-primary hover:bg-[var(--color-overlay-hover)] disabled:opacity-40"
                        >
                          Revise
                        </button>
                      </form>
                    )}

                    {activePreviewPath && (
                      <div className="mt-auto space-y-2.5 pt-4">
                        <ProjectExportBar
                          cardId={activeCard.id}
                          jobId={projectJob?.id}
                          videoPath={activePreviewPath}
                          title={activeCard.title}
                          onToast={showToast}
                        />
                        <a
                          href={`/api/media/stream?path=${encodeURIComponent(
                            activePreviewPath
                          )}&download=1`}
                          className="hud-cta flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold"
                        >
                          <Play className="h-4 w-4 fill-current" /> Download
                          rough cut
                        </a>
                        <button
                          onClick={() => handleRevealInFinder(activePreviewPath)}
                          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] py-2 text-xs font-medium text-primary hover:border-[var(--color-border-emphasized)]"
                        >
                          <FolderOpen className="h-3.5 w-3.5" /> Show in folder
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* DELIVERABLE 2: SCRIPTS & FOLDERS */}
                {deliverableTab === "script" && (
                  <ScriptsPanel
                    card={activeCard}
                    allCards={data.cards}
                    activeFolder={activeScriptFolder}
                    onChangeActiveFolder={setActiveScriptFolder}
                    working={sending && workingPersona === "script"}
                    onSaveScripts={handleSaveScripts}
                    onMoveScriptToProject={handleMoveScriptToProject}
                    onToast={showToast}
                  />
                )}

                {/* DELIVERABLE 3: RESEARCH */}
                {deliverableTab === "research" && (
                  <div className="flex min-h-0 flex-1 flex-col">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <AgentAvatar
                          persona="scout"
                          size={30}
                          working={sending && workingPersona === "scout"}
                        />
                        <h3 className="text-sm font-semibold text-primary">
                          Saved Research
                        </h3>
                      </div>
                      {activeCard.researchNotes && (
                        <button
                          type="button"
                          onClick={() =>
                            handleConfirmDeliverable("researchNotes", "")
                          }
                          className="rounded-md border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2 py-1 text-[10px] text-secondary hover:border-red-400/40 hover:text-[var(--color-text-error)]"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <div className="flex-1 overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3.5 text-xs leading-relaxed text-primary">
                      {activeCard.researchNotes
                        ? renderFormattedText(activeCard.researchNotes)
                        : 'No saved research yet.\n\nAsk Director/Scout to research angles, then click "Save to Research" on findings you want to keep.'}
                    </div>
                  </div>
                )}

              </aside>
            </div>
          )}

          {/* DEDICATED FULL-SCREEN PUBLISH VIEW */}
          {view === "publish" && (
            <div className="h-full overflow-y-auto p-5 lg:p-6">
              <PublishTab
                cards={data.cards}
                videoJobs={jobs}
                initialCardId={activeCard?.id}
                onRefresh={fetchState}
                onToast={showToast}
                onOpenPlugins={() => setView("plugins")}
                onRevealInFinder={handleRevealInFinder}
              />
            </div>
          )}

          {/* UTILITY VIEWS (Plugins / Viral Lab / Outreach / Brain & Skills / Settings) */}
          {view === "plugins" && (
            <div className="h-full overflow-y-auto p-5">
              <PluginsTab
                settings={data.settings}
                onSave={async (patch) => {
                  const res = await fetch("/api/settings", {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(patch),
                  });
                  if (res.ok) {
                    await fetchState();
                    showToast("Plugin saved");
                  } else {
                    showToast("Could not save the plugin. Try again.");
                  }
                  return res.ok;
                }}
                onCheckGmail={handleCheckProactiveNow}
                onSimulateAlert={handleSimulateBrandAlert}
                checkingInbox={checkingInbox}
                simulatingAlert={simulatingAlert}
              />
            </div>
          )}

          {view === "viral" && (
            <div className="h-full overflow-y-auto p-5">
              <ViralLabTab
                cards={data.cards}
                initialCardId={activeCard?.id}
                onRefresh={fetchState}
                onToast={showToast}
                onOpenStudio={() => {
                  setView("project");
                  setDeliverableTab("roughcut");
                }}
                onOpenPublish={(cardId) => {
                  setActiveCardId(cardId);
                  setView("publish");
                }}
              />
            </div>
          )}

          {view === "outreach" && (
            <div className="h-full overflow-y-auto p-5">
              <div className="mx-auto max-w-4xl space-y-6">
                <OutreachInbox
                  alerts={data.alerts || []}
                  gmailConfigured={gmailConfigured}
                  checkingInbox={checkingInbox}
                  onCheckGmail={handleCheckProactiveNow}
                  onRefresh={fetchState}
                  onToast={showToast}
                />

                <div className="space-y-3">
                  <h2 className="text-sm font-semibold text-primary">
                    Outbound Pitch Drafts
                  </h2>
                  {data.leads.map((lead) => (
                  <div key={lead.id} className="hud-panel rounded-2xl p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <AgentAvatar persona="thumbnail" size={24} />
                          <h3 className="text-base font-semibold text-primary">
                            {lead.brand}
                          </h3>
                          <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2 py-0.5 text-[11px] text-[var(--color-text-success)]">
                            {lead.estimatedDeal}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-secondary">
                          {lead.contactName} · {lead.contactEmail}
                        </div>
                      </div>
                      <button
                        onClick={() => handleDeleteLead(lead.id)}
                        className="rounded-lg p-1.5 text-secondary hover:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="mt-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3.5 text-xs">
                      <div className="font-semibold text-primary">
                        Subject: {lead.emailSubject}
                      </div>
                      <pre className="mt-2 whitespace-pre-wrap font-sans leading-relaxed text-primary">
                        {lead.emailBody}
                      </pre>
                    </div>
                    <div className="mt-3 flex gap-2">
                      {lead.status === "draft" && (
                        <button
                          onClick={() => handleUpdateLeadStatus(lead, "approved")}
                          className="hud-cta inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                        </button>
                      )}
                      <a
                        href={`mailto:${encodeURIComponent(
                          lead.contactEmail
                        )}?subject=${encodeURIComponent(
                          lead.emailSubject
                        )}&body=${encodeURIComponent(lead.emailBody)}`}
                        onClick={() => handleUpdateLeadStatus(lead, "sent")}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-1.5 text-xs font-medium text-primary"
                      >
                        <Mail className="h-3.5 w-3.5" /> Open in Mail
                      </a>
                    </div>
                  </div>
                ))}
                </div>
              </div>
            </div>
          )}

          {view === "brain" && (
            <div className="h-full overflow-y-auto p-5">
              <MemoryPanel notes={data.memories ?? []} messages={data.messages} dismissed={data.dismissedSuggestions ?? []}
                cards={data.cards} summaries={data.summaries ?? []}
                edit={setMemoryDraft} refresh={fetchState} onToast={showToast}/>
              <div className="mx-auto grid max-w-5xl grid-cols-1 gap-5 md:grid-cols-4">
                <div className="space-y-4">
                  <Button
                    label="Setup Guide"
                    variant="secondary"
                    size="sm"
                    icon={<Sparkles className="h-3.5 w-3.5" />}
                    onClick={() => setShowSetupWizard(true)}
                  />
                  <div>
                    <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-primary">
                      Brand Brain
                    </div>
                    <div className="space-y-1.5">
                      {data.brainFiles.map((file) => (
                        <button
                          key={file.filename}
                          onClick={() => {
                            setActiveBrainFolder("brain");
                            setActiveBrain(file.filename);
                            setBrainDraft(file.content);
                          }}
                          className={`w-full rounded-xl border px-3 py-2 text-left font-mono text-xs ${
                            activeBrainFolder === "brain" &&
                            activeBrain === file.filename
                              ? "hud-panel-active text-primary"
                              : "border-[var(--color-border)] bg-[var(--color-background-muted)] text-secondary hover:text-primary"
                          }`}
                        >
                          {file.filename}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-primary">
                      Agent Personas
                    </div>
                    <div className="space-y-1.5">
                      {(data.personaFiles || []).map((file) => {
                        const roleKey = file.name as AgentRole;
                        const label = AGENT_META[roleKey]
                          ? `${getAgentName(roleKey)} (${file.filename})`
                          : file.filename;
                        return (
                          <button
                            key={file.filename}
                            onClick={() => {
                              setActiveBrainFolder("personas");
                              setActiveBrain(file.filename);
                              setBrainDraft(file.content);
                            }}
                            className={`w-full truncate rounded-xl border px-3 py-2 text-left font-mono text-xs ${
                              activeBrainFolder === "personas" &&
                              activeBrain === file.filename
                                ? "hud-panel-active text-primary"
                                : "border-[var(--color-border)] bg-[var(--color-background-muted)] text-secondary hover:text-primary"
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-300">
                      Pluggable Skills
                    </div>
                    <div className="space-y-1.5">
                      {(data.skillFiles || []).map((file) => (
                        <button
                          key={file.filename}
                          onClick={() => {
                            setActiveBrainFolder("skills");
                            setActiveBrain(file.filename);
                            setBrainDraft(file.content);
                          }}
                          className={`w-full rounded-xl border px-3 py-2 text-left font-mono text-xs ${
                            activeBrainFolder === "skills" &&
                            activeBrain === file.filename
                              ? "hud-panel-active text-amber-100"
                              : "border-[var(--color-border)] bg-[var(--color-background-muted)] text-secondary hover:text-primary"
                          }`}
                        >
                          {file.filename}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="hud-panel flex flex-col rounded-2xl p-4 md:col-span-3">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="font-mono text-xs text-primary">
                      data/{activeBrainFolder}/{activeBrain}
                    </span>
                    <button
                      onClick={handleSaveBrain}
                      disabled={savingBrain}
                      className="hud-cta rounded-lg px-4 py-1.5 text-xs font-semibold"
                    >
                      {savingBrain ? "Saving..." : "Save File"}
                    </button>
                  </div>
                  <textarea
                    value={brainDraft}
                    onChange={(e) => setBrainDraft(e.target.value)}
                    rows={18}
                    className="w-full flex-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3.5 font-mono text-xs leading-relaxed text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                  />
                </div>
              </div>
            </div>
          )}

          {view === "settings" && (
            <div className="h-full overflow-y-auto p-5">
              <div className="mx-auto max-w-4xl space-y-5">
                <div className="hud-panel rounded-2xl p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-primary">
                      Local Tools
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        fetch("/api/cli-status", { cache: "no-store" })
                          .then((r) => r.json())
                          .then((d) => {
                            setCliStatus(d);
                            showToast("Rechecked local tools");
                          })
                          .catch(() => {});
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-secondary hover:text-primary"
                    >
                      <RefreshCw className="h-3 w-3" /> Recheck
                    </button>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
                    {(
                      [
                        ["Claude CLI", cliStatus?.claude],
                        ["Codex CLI", cliStatus?.codex],
                        ["Antigravity CLI", cliStatus?.antigravity],
                        ["FFmpeg", cliStatus?.ffmpeg],
                        ["yt-dlp", cliStatus?.ytDlp],
                        ["Whisper", cliStatus?.whisper],
                        ["Python 3", cliStatus?.python3],
                      ] as [string, boolean | undefined][]
                    ).map(([label, ok]) => (
                      <span
                        key={label}
                        className={`rounded-full border px-2.5 py-0.5 font-medium ${
                          ok
                            ? "border-emerald-400/30 bg-emerald-500/15 text-[var(--color-text-success)]"
                            : "border-[var(--color-border)] bg-[var(--color-background-muted)] text-secondary"
                        }`}
                      >
                        {label}: {ok === undefined ? "..." : ok ? "Ready" : "Not installed"}
                      </span>
                    ))}
                  </div>
                  {cliStatus &&
                    (!cliStatus.claude ||
                      !cliStatus.codex ||
                      !cliStatus.antigravity ||
                      !cliStatus.ffmpeg ||
                      !cliStatus.ytDlp ||
                      !cliStatus.whisper) && (
                      <div className="mt-3 space-y-1.5 border-t border-[var(--color-border)] pt-3">
                        {(
                          [
                            [
                              "Claude Pro",
                              !cliStatus.claude,
                              `npm install -g @anthropic-ai/claude-code${cliStatus.platform === "win32" ? ";" : " &&"} claude login`,
                            ],
                            [
                              "ChatGPT Plus",
                              !cliStatus.codex,
                              `npm install -g @openai/codex${cliStatus.platform === "win32" ? ";" : " &&"} codex login`,
                            ],
                            [
                              "Antigravity",
                              !cliStatus.antigravity,
                              cliStatus.platform === "win32"
                                ? "See Google Antigravity's CLI install page for Windows, then run: agy"
                                : "curl -fsSL https://antigravity.google/cli/install.sh | bash && agy",
                            ],
                            [
                              "Media tools",
                              !cliStatus.ffmpeg || !cliStatus.ytDlp || !cliStatus.whisper,
                              cliStatus.platform === "win32"
                                ? "winget install Gyan.FFmpeg; winget install yt-dlp.yt-dlp  (whisper-cli.exe: whisper.cpp releases page)"
                                : cliStatus.platform === "linux"
                                  ? "sudo apt install ffmpeg yt-dlp  (whisper-cli: build whisper.cpp)"
                                  : "brew install ffmpeg yt-dlp whisper-cpp",
                            ],
                          ] as [string, boolean, string][]
                        )
                          .filter(([, missing]) => missing)
                          .map(([label, , cmd]) => (
                            <div
                              key={label}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-1.5 text-[11px]"
                            >
                              <div className="min-w-0 flex-1 truncate">
                                <span className="mr-2 font-semibold text-primary">
                                  {label}:
                                </span>
                                <code className="font-mono text-secondary">
                                  {cmd}
                                </code>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(cmd);
                                  showToast(`Copied ${label} install command`);
                                }}
                                className="shrink-0 rounded-md border border-[var(--color-border)] bg-[var(--color-background-surface)] px-2 py-0.5 text-[10px] font-medium text-primary hover:border-[var(--color-border-emphasized)]"
                              >
                                Copy
                              </button>
                            </div>
                          ))}
                      </div>
                    )}
                </div>

                <div className="hud-panel rounded-2xl p-5">
                  <h2 className="text-sm font-semibold text-primary">
                    Studio Profile
                  </h2>
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs text-secondary">
                        Your Name
                      </label>
                      <input
                        value={settingsDraft.profile?.creatorName || ""}
                        onChange={(e) =>
                          setSettingsDraft({
                            ...settingsDraft,
                            profile: {
                              creatorName: e.target.value,
                              studioName: settingsDraft.profile?.studioName || "Nextdraft",
                              initials: settingsDraft.profile?.initials || "AL",
                            },
                          })
                        }
                        placeholder="Creator"
                        className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-secondary">
                        Studio Name
                      </label>
                      <input
                        value={settingsDraft.profile?.studioName || ""}
                        onChange={(e) =>
                          setSettingsDraft({
                            ...settingsDraft,
                            profile: {
                              creatorName: settingsDraft.profile?.creatorName || "Creator",
                              studioName: e.target.value,
                              initials: settingsDraft.profile?.initials || "AL",
                            },
                          })
                        }
                        placeholder="Creator Studio"
                        className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs text-secondary">
                        Badge Initials
                      </label>
                      <input
                        maxLength={3}
                        value={settingsDraft.profile?.initials || ""}
                        onChange={(e) =>
                          setSettingsDraft({
                            ...settingsDraft,
                            profile: {
                              creatorName: settingsDraft.profile?.creatorName || "Creator",
                              studioName: settingsDraft.profile?.studioName || "Nextdraft",
                              initials: e.target.value.toUpperCase(),
                            },
                          })
                        }
                        placeholder="CS"
                        className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs uppercase text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                      />
                    </div>
                  </div>
                </div>

                <div className="hud-panel rounded-2xl p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-primary">
                      Agent Model Routing
                    </h2>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleApplyRoutingPreset("claude")}
                        disabled={savingSettings}
                        className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2.5 py-1 text-[11px] font-medium text-primary hover:border-[var(--color-border-emphasized)] disabled:opacity-40"
                      >
                        Claude Pro
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyRoutingPreset("codex")}
                        disabled={savingSettings}
                        className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2.5 py-1 text-[11px] font-medium text-primary hover:border-[var(--color-border-emphasized)] disabled:opacity-40"
                      >
                        ChatGPT Plus
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyRoutingPreset("antigravity")}
                        disabled={savingSettings}
                        className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2.5 py-1 text-[11px] font-medium text-primary hover:border-[var(--color-border-emphasized)] disabled:opacity-40"
                      >
                        Antigravity
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyRoutingPreset("openrouter")}
                        disabled={savingSettings}
                        className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2.5 py-1 text-[11px] font-medium text-primary hover:border-[var(--color-border-emphasized)] disabled:opacity-40"
                      >
                        OpenRouter
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyRoutingPreset("grok")}
                        disabled={savingSettings}
                        className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2.5 py-1 text-[11px] font-medium text-primary hover:border-[var(--color-border-emphasized)] disabled:opacity-40"
                      >
                        Grok
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyRoutingPreset("mixed")}
                        disabled={savingSettings}
                        className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-2.5 py-1 text-[11px] font-medium text-secondary hover:border-[var(--color-border-emphasized)] hover:text-primary disabled:opacity-40"
                      >
                        Mixed
                      </button>
                    </div>
                  </div>
                  {cliStatus?.codex && !cliStatus.codexModels?.length && (
                    <p className="mt-3 text-xs text-secondary">
                      Could not load Codex models. Use Auto or update the Codex CLI and select Recheck under Local Tools.
                    </p>
                  )}
                  {settingsDraft.roleModels.editor.provider !== "claude-cli" &&
                    settingsDraft.roleModels.editor.provider !== "codex-cli" && (
                      <p className="mt-3 text-xs text-secondary">
                        Cutter uses Claude CLI for video edits with this setting. Select ChatGPT Plus CLI to render with ChatGPT.
                      </p>
                    )}
                  <div className="mt-4 space-y-2.5">
                    {(Object.keys(AGENT_META) as AgentRole[]).map((role) => (
                      <div
                        key={role}
                        className="grid grid-cols-1 items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-background-muted)] p-3 sm:grid-cols-12"
                      >
                        <div className="flex items-center gap-2 sm:col-span-4">
                          <AgentAvatar
                            persona={AGENT_META[role].persona}
                            size={24}
                          />
                          <input
                            value={
                              settingsDraft.customAgents?.[role]?.name ??
                              AGENT_META[role].name
                            }
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                customAgents: {
                                  ...(settingsDraft.customAgents || {}),
                                  [role]: {
                                    ...(settingsDraft.customAgents?.[role] || {}),
                                    name: e.target.value,
                                  },
                                },
                              })
                            }
                            placeholder={AGENT_META[role].name}
                            className="w-full min-w-0 rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-xs font-semibold text-primary outline-none hover:border-[var(--color-border)] focus:border-[var(--color-border-emphasized)] focus:bg-[var(--color-background-surface)]"
                            title="Click to rename agent"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const personaFile = (data.personaFiles || []).find(
                                (f) => f.filename === `${role}.md`
                              );
                              setActiveBrainFolder("personas");
                              setActiveBrain(`${role}.md`);
                              setBrainDraft(personaFile?.content || "");
                              setView("brain");
                            }}
                            className="shrink-0 rounded-md border border-[var(--color-border)] bg-[var(--color-background-surface)] px-2 py-0.5 text-[10px] font-medium text-secondary hover:border-[var(--color-border-emphasized)] hover:text-primary"
                          >
                            Prompt
                          </button>
                        </div>
                        <select
                          value={settingsDraft.roleModels[role].provider}
                          onChange={(e) => {
                            const nextProvider = e.target.value as ProviderId;
                            const firstModel =
                              PROVIDER_MODELS[nextProvider]?.[0]?.value ?? "default";
                            setSettingsDraft({
                              ...settingsDraft,
                              roleModels: {
                                ...settingsDraft.roleModels,
                                [role]: {
                                  provider: nextProvider,
                                  model: firstModel,
                                },
                              },
                            });
                          }}
                          className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background-surface)] px-2.5 py-1.5 text-xs text-primary sm:col-span-4"
                        >
                          <option value="claude-cli">Claude Code CLI</option>
                          <option value="codex-cli">Codex CLI</option>
                          <option value="antigravity-cli">Antigravity CLI</option>
                          <option value="openrouter">OpenRouter (All Models)</option>
                          <option value="grok">Grok (xAI API)</option>
                          <option value="gemini">Google Gemini</option>
                          <option value="anthropic">Anthropic API</option>
                          <option value="openai">OpenAI API</option>
                          <option value="ollama">Ollama (Local)</option>
                          <option value="demo">Demo Mode</option>
                        </select>
                        <select
                          value={settingsDraft.roleModels[role].model}
                          onChange={(e) =>
                            setSettingsDraft({
                              ...settingsDraft,
                              roleModels: {
                                ...settingsDraft.roleModels,
                                [role]: {
                                  ...settingsDraft.roleModels[role],
                                  model: e.target.value,
                                },
                              },
                            })
                          }
                          className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background-surface)] px-2.5 py-1.5 text-xs text-primary sm:col-span-4"
                        >
                          {!(providerModels[settingsDraft.roleModels[role].provider] ?? []).some(
                              (m) => m.value === settingsDraft.roleModels[role].model
                            ) && (
                              <option value={settingsDraft.roleModels[role].model}>
                                {settingsDraft.roleModels[role].model} (saved)
                              </option>
                            )}
                          {(
                            providerModels[
                              settingsDraft.roleModels[role].provider
                            ] ?? [{ value: "default", label: "Auto" }]
                          ).map((m) => (
                            <option key={m.value} value={m.value}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 flex justify-end">
                    <button
                      onClick={handleSaveSettings}
                      disabled={savingSettings}
                      className="hud-cta rounded-xl px-5 py-2 text-xs font-semibold"
                    >
                      {savingSettings ? "Saving..." : "Save Settings"}
                    </button>
                  </div>
                </div>

                <div className="hud-panel rounded-2xl p-5">
                  <h2 className="text-sm font-semibold text-primary">
                    API Keys (Optional)
                  </h2>
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {(
                      [
                        ["openrouter", "OpenRouter API Key (1 key for all models)", "sk-or-..."],
                        ["grok", "Grok (xAI) API Key", "xai-..."],
                        ["gemini", "Google Gemini API Key", "AIza..."],
                        ["anthropic", "Anthropic API Key", "sk-ant-..."],
                        ["openai", "OpenAI API Key", "sk-..."],
                      ] as const
                    ).map(([key, label, ph]) => (
                      <div key={key}>
                        <label className="mb-1 block text-xs text-secondary">
                          {label}
                        </label>
                        <input
                          type="password"
                          value={settingsDraft.apiKeys[key] || ""}
                          onChange={(e) =>
                            setSettingsDraft({
                              ...settingsDraft,
                              apiKeys: {
                                ...settingsDraft.apiKeys,
                                [key]: e.target.value,
                              },
                            })
                          }
                          placeholder={ph}
                          className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background-muted)] px-3 py-2 text-xs text-primary outline-none focus:border-[var(--color-border-emphasized)]"
                        />
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 flex justify-end">
                    <button
                      onClick={handleSaveSettings}
                      disabled={savingSettings}
                      className="hud-cta rounded-xl px-5 py-2 text-xs font-semibold"
                    >
                      {savingSettings ? "Saving..." : "Save Keys & Profile"}
                    </button>
                  </div>
                </div>

                <div className="hud-panel rounded-2xl p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-semibold text-primary">
                        Software Updates
                      </h2>
                      <div className="mt-0.5 text-xs text-secondary">
                        Nextdraft v{studioPackage.version} · {updateInfo?.localSha ? `Build ${updateInfo.localSha}` : "Ownvero/nextdraft"}
                        <div>Checks every six hours while open. You choose when to install.</div>
                      </div>
                      {updateInfo && (
                        <div className="mt-1 text-xs text-secondary">
                          {updateStatusMessage(updateInfo)}
                          {updateInfo.status === "available" && (
                            <div className="mt-2 max-w-xl space-y-1">
                              {updateInfo.releaseNotes && (
                                <details>
                                  <summary className="cursor-pointer font-medium text-primary">What’s new</summary>
                                  <p className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words">{updateInfo.releaseNotes}</p>
                                </details>
                              )}
                              <div className="flex gap-3">
                                <a className="underline" href={updateInfo.releaseUrl} target="_blank" rel="noreferrer">Release notes</a>
                                <a className="underline" href={updateInfo.compareUrl} target="_blank" rel="noreferrer">Review changes</a>
                              </div>
                            </div>
                          )}
                          {(updateInfo.status === "archive" || updateInfo.status === "diverged") && (
                            <>
                              {" "}
                              <a className="underline" href={UPDATE_GUIDE_URL} target="_blank" rel="noreferrer">
                                Upgrade instructions
                              </a>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        label={checkingUpdate ? "Checking..." : "Check for Updates"}
                        variant="secondary"
                        size="sm"
                        icon={
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${
                              checkingUpdate ? "animate-spin" : ""
                            }`}
                          />
                        }
                        onClick={handleCheckForUpdates}
                        isDisabled={checkingUpdate || installingUpdate}
                      />
                      {updateInfo?.status === "available" && (
                        <Button
                          label={installingUpdate ? "Updating..." : "Install Update"}
                          variant="primary"
                          size="sm"
                          onClick={handleInstallUpdate}
                          isDisabled={checkingUpdate || installingUpdate}
                        />
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* MAUSE-STYLE PROACTIVE BRAND DEAL POPUP */}
      {activePopupAlert && (
        <ProactivePopup
          alert={activePopupAlert}
          gmailConfigured={gmailConfigured}
          onRefresh={fetchState}
          onToast={showToast}
          onClose={() =>
            setHiddenAlertIds((prev) => [...prev, activePopupAlert.id])
          }
        />
      )}

      {/* FIRST-RUN / RE-OPENABLE SETUP GUIDE */}
      {(showSetupWizard || data.settings.onboardingCompleted === false) && (
        <OnboardingWizard
          settings={data.settings}
          cliStatus={cliStatus}
          onRecheckCli={() => {
            fetch("/api/cli-status", { cache: "no-store" })
              .then((r) => r.json())
              .then((d) => {
                setCliStatus(d);
                showToast("Rechecked local tools");
              })
              .catch(() => {});
          }}
          onComplete={async (nextSettings) => {
            const res = await fetch("/api/settings", {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(settingsPatch(data.settings, nextSettings)),
            });
            if (res.ok) {
              setShowSetupWizard(false);
              await fetchState({ syncDrafts: true });
              showToast("Studio setup complete");
            }
          }}
          onSkip={async () => {
            setShowSetupWizard(false);
            if (data.settings.onboardingCompleted === false) {
              await fetch("/api/settings", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ onboardingCompleted: true }),
              });
              await fetchState({ syncDrafts: true });
            }
          }}
          onToast={showToast}
        />
      )}

      {/* TOAST */}
      {toast && (
        <div className="hud-panel-active fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl px-4 py-2.5 text-xs font-medium text-primary">
          {toast}
        </div>
      )}
    </div>
  );
}
