import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { NextRequest, NextResponse } from "next/server";
import {
  bangOnProKind,
  exportVideoProject,
  findBangOnProAppPath,
  isBangOnProInstalled,
  type ProjectExportFormat,
} from "@/lib/project-export";
import { approvedBrief, HandoffError } from "@/lib/handoff";
import { scrubCurrentSecrets } from "@/lib/server-redact";
import { readDb, updateDb } from "@/lib/store";
import { UnsafePathError, resolveSafeFile } from "@/lib/safe-paths";

const execFileAsync = promisify(execFile);

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    bangOnInstalled: isBangOnProInstalled(),
    bangOnKind: bangOnProKind(findBangOnProAppPath()),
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
      /** An editing brief the creator approved. */
      briefId?: string;
    };

    const format = body.format;
    if (format !== "premiere" && format !== "davinci" && format !== "bangon" && format !== "filmcraft") {
      return NextResponse.json(
        { error: 'format must be "premiere", "davinci", "bangon", or "filmcraft"' },
        { status: 400 }
      );
    }

    const brief = body.briefId || format === "filmcraft" ? await approvedBrief(body.briefId) : undefined;
    if (brief && (brief.cut.jobId !== body.jobId || body.videoPath)) {
      return NextResponse.json({ error: "This editing brief belongs to a different cut." }, { status: 409 });
    }

    const db = readDb();
    const job = body.jobId
      ? db.videoJobs.find((j) => j.id === body.jobId)
      : body.cardId
      ? [...db.videoJobs]
          .filter((j) => j.cardId === body.cardId && j.outputVideoPath)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]
      : undefined;
    if (body.jobId && (!job || (body.cardId && job.cardId !== body.cardId))) {
      return NextResponse.json({ error: "Video job not found for this project" }, { status: 404 });
    }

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
      brief,
    });

    if (card) {
      updateDb((current) => {
        const nextCard = current.cards.find((c) => c.id === card.id);
        if (!nextCard || nextCard.footagePath !== card.footagePath ||
            nextCard.renderedVideoPath !== card.renderedVideoPath ||
            (job && current.videoJobs.find((j) => j.id === job.id)?.outputVideoPath !== job.outputVideoPath)) {
          return;
        }
        const transcript = !nextCard.transcript && result.transcriptUsed;
        if (format !== "premiere" && !transcript) return;
        if (format === "premiere") nextCard.premiereXmlPath = result.filePath;
        if (transcript) nextCard.transcript = transcript;
        nextCard.updatedAt = new Date().toISOString();
        return nextCard;
      });
    }

    const bangOnAppPath = findBangOnProAppPath();
    const bangOnInstalled = bangOnAppPath !== null;
    let openedInApp = false;

    const kind = bangOnProKind(bangOnAppPath);
    if (body.openInApp && bangOnAppPath && (format === "bangon" ? kind === "legacy" : format === "filmcraft" && kind === "filmcraft")) {
      try {
        if (format === "filmcraft") {
          // The app opens its own projects. A timeline comes in through File > Import, so show the file as well.
          await execFileAsync("open", ["-R", result.filePath], { timeout: 10_000 });
          await execFileAsync("open", ["-a", bangOnAppPath], { timeout: 10_000 });
        } else {
          await execFileAsync("open", ["-a", bangOnAppPath, result.filePath], { timeout: 10_000 });
        }
        openedInApp = true;
      } catch {
        openedInApp = false;
      }
    }

    return NextResponse.json({
      ok: true,
      ...result,
      bangOnInstalled,
      bangOnKind: kind,
      openedInApp,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Could not export video project";
    return NextResponse.json(
      { error: scrubCurrentSecrets(message) },
      { status: err instanceof HandoffError ? err.status : 500 }
    );
  }
}
