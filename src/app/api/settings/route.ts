import { NextRequest, NextResponse } from "next/server";
import { readDb, writeDb } from "@/lib/store";
import { ensureProactiveWatcherStarted } from "@/lib/proactive-watcher";
import type { SettingsConfig } from "@/lib/types";
import { redactSettings, sanitizeSettingsPatch } from "@/lib/redact";

export async function PUT(req: NextRequest) {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return NextResponse.json({ error: "Settings must be a JSON object." }, { status: 400 });
  }
  const body = sanitizeSettingsPatch(raw as Partial<SettingsConfig>);
  const db = readDb();
  db.settings = {
    ...db.settings,
    ...body,
    apiKeys: {
      ...db.settings.apiKeys,
      ...(body.apiKeys ?? {}),
    },
    roleModels: {
      ...db.settings.roleModels,
      ...(body.roleModels ?? {}),
    },
    proactive: {
      ...db.settings.proactive,
      ...(body.proactive ?? {}),
    },
    plugins: {
      youtube: {
        ...db.settings.plugins.youtube,
        ...(body.plugins?.youtube ?? {}),
      },
      instagram: {
        ...db.settings.plugins.instagram,
        ...(body.plugins?.instagram ?? {}),
      },
      tiktok: {
        ...db.settings.plugins.tiktok,
        ...(body.plugins?.tiktok ?? {}),
      },
      ...(db.settings.plugins.twitter || body.plugins?.twitter
        ? {
            twitter: {
              connected: false,
              handle: "",
              ...(db.settings.plugins.twitter ?? {}),
              ...(body.plugins?.twitter ?? {}),
            },
          }
        : {}),
    },
  };
  writeDb(db);
  ensureProactiveWatcherStarted();
  return NextResponse.json({ settings: redactSettings(db.settings) });
}
