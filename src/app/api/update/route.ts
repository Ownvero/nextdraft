import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const execFileAsync = promisify(execFile);
const UPSTREAM_REPO = "Ownvero/asklibz-studio";
const UPSTREAM_URL = `https://github.com/${UPSTREAM_REPO}.git`;

async function git(args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    cwd: process.cwd(),
    timeout: 30_000,
  });
  return stdout.trim();
}

export async function GET() {
  try {
    let localSha = "";
    let localFullSha = "";
    try {
      localSha = await git(["rev-parse", "--short", "HEAD"]);
      localFullSha = await git(["rev-parse", "HEAD"]);
    } catch {
      return NextResponse.json({
        supported: false,
        upToDate: true,
        repoUrl: `https://github.com/${UPSTREAM_REPO}`,
        message: "Not a git checkout.",
      });
    }

    const res = await fetch(
      `https://api.github.com/repos/${UPSTREAM_REPO}/commits/main`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "AskLibz-Studio-Updater",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      }
    );

    if (!res.ok) {
      return NextResponse.json({
        supported: true,
        upToDate: true,
        localSha,
        repoUrl: `https://github.com/${UPSTREAM_REPO}`,
        error: `GitHub returned HTTP ${res.status}`,
      });
    }

    const json = (await res.json()) as {
      sha?: string;
      commit?: {
        message?: string;
        committer?: { date?: string };
      };
    };

    const remoteFullSha = json.sha || "";
    const remoteSha = remoteFullSha.slice(0, 7);
    const upToDate =
      Boolean(remoteFullSha) &&
      (localFullSha === remoteFullSha || localSha === remoteSha);

    return NextResponse.json({
      supported: true,
      upToDate,
      localSha,
      remoteSha,
      latestMessage: (json.commit?.message || "").split("\n")[0],
      latestDate: json.commit?.committer?.date || "",
      repoUrl: `https://github.com/${UPSTREAM_REPO}`,
    });
  } catch (err) {
    return NextResponse.json({
      supported: true,
      upToDate: true,
      repoUrl: `https://github.com/${UPSTREAM_REPO}`,
      error: err instanceof Error ? err.message : "Could not check for updates",
    });
  }
}

export async function POST() {
  try {
    const beforePkg = await git(["rev-parse", "HEAD:package.json"]).catch(() => "");

    // Pull fast-forward from upstream public repo without touching git-ignored data/db.json or data/brain/*.md
    const pullOutput = await git(["pull", "--ff-only", UPSTREAM_URL, "main"]);

    const afterPkg = await git(["rev-parse", "HEAD:package.json"]).catch(() => "");
    let installedDeps = false;
    if (beforePkg && afterPkg && beforePkg !== afterPkg) {
      await execFileAsync("npm", ["install"], {
        cwd: process.cwd(),
        timeout: 120_000,
      });
      installedDeps = true;
    }

    const newSha = await git(["rev-parse", "--short", "HEAD"]);
    return NextResponse.json({
      ok: true,
      localSha: newSha,
      installedDeps,
      output: pullOutput,
      message: installedDeps
        ? `Updated to ${newSha} and installed new packages. Reload the app.`
        : `Updated to ${newSha}. Reload the app to use the latest changes.`,
    });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Could not pull upstream update";
    return NextResponse.json(
      {
        error: `${msg}. If you edited local source files, run "./update.sh" in Terminal.`,
      },
      { status: 500 }
    );
  }
}
