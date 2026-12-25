import { NextResponse } from "next/server";
import {
  getMonthSpendUsd,
  getTodaySpendUsd,
  readBrainFiles,
  readPersonaFiles,
  readSkillFiles,
} from "@/lib/store";
import { ensureProactiveWatcherStarted } from "@/lib/proactive-watcher";
import { getActiveChats } from "@/lib/agents";
import { createSecretScrubber, redactSettings, redactVideoJob } from "@/lib/redact";
import { recoverInterruptedVideoJobs } from "@/lib/video-jobs";

export const dynamic = "force-dynamic";

export async function GET() {
  ensureProactiveWatcherStarted();
  const db = recoverInterruptedVideoJobs();
  const brainFiles = readBrainFiles();
  const skillFiles = readSkillFiles();
  const personaFiles = readPersonaFiles();
  const scrub = createSecretScrubber(db.settings);
  return NextResponse.json({
    cards: db.cards.map((card) => ({ ...card, editNotes: card.editNotes && scrub(card.editNotes) })),
    leads: db.leads,
    messages: db.messages.map((message) => message.sender === "user" ? message : {
      ...message,
      content: scrub(message.content),
      model: message.model && scrub(message.model),
    }),
    costLogs: db.costLogs.slice(-50).reverse().map((log) => ({ ...log, model: scrub(log.model) })),
    videoJobs: db.videoJobs.map((job) => redactVideoJob(job, db.settings)),
    alerts: db.alerts,
    activeChats: getActiveChats(),
    todaySpendUsd: getTodaySpendUsd(db.costLogs),
    monthSpendUsd: getMonthSpendUsd(db.costLogs),
    settings: redactSettings(db.settings),
    memories: db.memories ?? [],
    summaries: db.summaries ?? [],
    dismissedSuggestions: db.dismissedSuggestions ?? [],
    brainFiles,
    skillFiles,
    personaFiles,
  });
}
