import { NextRequest, NextResponse } from "next/server";
import { readDb, writeDb } from "@/lib/store";
import { ensureProactiveWatcherStarted } from "@/lib/proactive-watcher";
import type { SettingsConfig } from "@/lib/types";

export async function PUT(req: NextRequest) {
  const body = (await req.json()) as Partial<SettingsConfig>;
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
    },
  };
  writeDb(db);
  ensureProactiveWatcherStarted();
  return NextResponse.json({ settings: db.settings });
}
