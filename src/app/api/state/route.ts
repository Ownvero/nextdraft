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
import { redactSettings } from "@/lib/redact";
import { recoverInterruptedVideoJobs } from "@/lib/video-jobs";

export const dynamic = "force-dynamic";

export async function GET() {
  ensureProactiveWatcherStarted();
  const db = recoverInterruptedVideoJobs();
  const brainFiles = readBrainFiles();
  const skillFiles = readSkillFiles();
  const personaFiles = readPersonaFiles();
  return NextResponse.json({
    cards: db.cards,
    leads: db.leads,
    messages: db.messages,
    costLogs: db.costLogs.slice(-50).reverse(),
    videoJobs: db.videoJobs,
    alerts: db.alerts,
    activeChats: getActiveChats(),
    todaySpendUsd: getTodaySpendUsd(db.costLogs),
    monthSpendUsd: getMonthSpendUsd(db.costLogs),
    settings: redactSettings(db.settings),
    brainFiles,
    skillFiles,
    personaFiles,
  });
}
