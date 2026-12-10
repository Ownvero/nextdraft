import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { NextRequest, NextResponse } from "next/server";
import {
  exportVideoProject,
  findBangOnProAppPath,
  isBangOnProInstalled,
  type ProjectExportFormat,
} from "@/lib/project-export";
import { readDb, writeDb } from "@/lib/store";
import { UnsafePathError, resolveSafeFile } from "@/lib/safe-paths";

const execFileAsync = promisify(execFile);

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    bangOnInstalled: isBangOnProInstalled(),
    platform: process.platform,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      format?: ProjectExportFormat;
      cardId?: string;
      jobId?: string;
      videoPath?: string;
      title?: string;
      openInApp?: boolean;
    };

    const format = body.format;
    if (format !== "premiere" && format !== "davinci" && format !== "bangon") {
      return NextResponse.json(
        { error: 'format must be "premiere", "davinci", or "bangon"' },
        { status: 400 }
      );
    }

    const db = readDb();
    const job = body.jobId
      ? db.videoJobs.find((j) => j.id === body.jobId)
      : body.cardId
      ? [...db.videoJobs]
          .filter((j) => j.cardId === body.cardId && j.outputVideoPath)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
      : undefined;

    const card = body.cardId
      ? db.cards.find((c) => c.id === body.cardId)
      : job?.cardId
      ? db.cards.find((c) => c.id === job.cardId)
      : undefined;

    let requestedVideo = "";
    if (body.videoPath) {
      try {
        requestedVideo = resolveSafeFile(body.videoPath, ["video"]);
      } catch (err) {
        if (err instanceof UnsafePathError) return NextResponse.json({ error: err.message }, { status: err.status });
        throw err;
      }
    }
    const primaryVideoPath =
      requestedVideo ||
      (job?.outputVideoPath &&
        fs.existsSync(job.outputVideoPath) &&
        job.outputVideoPath) ||
      (card?.renderedVideoPath &&
        fs.existsSync(card.renderedVideoPath) &&
        card.renderedVideoPath) ||
      (card?.footagePath &&
        fs.existsSync(card.footagePath) &&
        card.footagePath) ||
      "";

    if (!primaryVideoPath) {
      return NextResponse.json(
        {
          error:
            "No video file found for this project yet. Attach or render a video first.",
        },
        { status: 400 }
      );
    }

    const extraFootagePaths: string[] = [];
    if (job?.footagePaths?.length) {
      extraFootagePaths.push(...job.footagePaths);
    }
    if (card?.footagePath) {
      extraFootagePaths.push(card.footagePath);
    }

    const fallbackTitle =
      body.title?.trim() ||
      card?.title ||
      job?.title ||
      path.parse(primaryVideoPath).name;

    const result = await exportVideoProject({
      format,
      title: fallbackTitle,
      primaryVideoPath,
      extraFootagePaths,
      existingTranscript: card?.transcript,
      srtPath: card?.srtPath,
      workDir: job?.workDir,
      script: card?.script,
      summary: job?.summary,
    });

    if (card) {
      const idx = db.cards.findIndex((c) => c.id === card.id);
      if (idx !== -1) {
        let changed = false;
        const nextCard = { ...db.cards[idx] };
        if (format === "premiere") {
          nextCard.premiereXmlPath = result.filePath;
          changed = true;
        }
        if (result.transcriptUsed && !nextCard.transcript) {
          nextCard.transcript = result.transcriptUsed;
          changed = true;
        }
        if (changed) {
          nextCard.updatedAt = new Date().toISOString();
          db.cards[idx] = nextCard;
          writeDb(db);
        }
      }
    }

    const bangOnAppPath = findBangOnProAppPath();
    const bangOnInstalled = bangOnAppPath !== null;
    let openedInApp = false;

    if (body.openInApp && format === "bangon" && bangOnAppPath) {
      try {
        const targetToOpen = result.filePath;
        await execFileAsync("open", ["-a", bangOnAppPath, targetToOpen], {
          timeout: 10_000,
        });
        await execFileAsync(
          "osascript",
          ["-e", 'tell application id "com.bangon.editor" to activate'],
          { timeout: 5_000 }
        ).catch(() => {});
        openedInApp = true;
      } catch {
        openedInApp = false;
      }
    }

    return NextResponse.json({
      ok: true,
      ...result,
      bangOnInstalled,
      openedInApp,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Could not export video project";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
