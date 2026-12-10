import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const execFileAsync = promisify(execFile);
const UPSTREAM_REPO = "Ownvero/nextdraft";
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
          "User-Agent": "Nextdraft-Updater",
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

    // Reviewable summary of what would change (GitHub compare API).
    let changedFiles: string[] = [];
    let commitCount: number | undefined;
    if (!upToDate && remoteFullSha && localFullSha) {
      try {
        const cmp = await fetch(
          `https://api.github.com/repos/${UPSTREAM_REPO}/compare/${localFullSha}...${remoteFullSha}`,
          {
            headers: { Accept: "application/vnd.github+json", "User-Agent": "Nextdraft-Updater" },
            cache: "no-store",
            signal: AbortSignal.timeout(8000),
          }
        );
        if (cmp.ok) {
          const c = (await cmp.json()) as { status?: string; total_commits?: number; files?: { filename: string }[] };
          // "behind": upstream main is behind this checkout (local commits) — nothing to install.
          if (c.status === "behind" || c.status === "identical") {
            return NextResponse.json({ supported: true, upToDate: true, localSha, remoteSha, repoUrl: `https://github.com/${UPSTREAM_REPO}`, note: "Your copy is ahead of the public release." });
          }
          commitCount = c.total_commits;
          changedFiles = (c.files ?? []).map((f) => f.filename).slice(0, 200);
        }
      } catch {}
    }

    return NextResponse.json({
      supported: true,
      upToDate,
      localSha,
      remoteSha,
      remoteFullSha,
      commitCount,
      changedFiles,
      compareUrl:
        !upToDate && localFullSha && remoteFullSha
          ? `https://github.com/${UPSTREAM_REPO}/compare/${localFullSha}...${remoteFullSha}`
          : undefined,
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

const SHA_RE = /^[0-9a-f]{40}$/;

async function trackedChanges(): Promise<string> {
  return git(["status", "--porcelain", "--untracked-files=no"]);
}

/**
 * Applies exactly the upstream commit the user reviewed.
 * Body: { expectedSha: "<40-hex remote main SHA shown by GET>" }
 * - fetches main from the fixed upstream URL (HTTPS, github.com/Ownvero/nextdraft),
 *   regardless of what the local `origin` points at;
 * - refuses unless FETCH_HEAD equals expectedSha and is a fast-forward of HEAD;
 * - refuses if tracked files have local edits;
 * - installs dependencies only from the committed lockfile (npm ci, no
 *   install scripts) and rolls the code back if that fails.
 */
export async function POST(req: Request) {
  let expectedSha = "";
  try {
    const body = (await req.json()) as { expectedSha?: unknown };
    expectedSha = typeof body.expectedSha === "string" ? body.expectedSha.trim().toLowerCase() : "";
  } catch {}
  if (!SHA_RE.test(expectedSha)) {
    return NextResponse.json(
      { error: "Review the update first: expectedSha (the full commit shown in the update panel) is required." },
      { status: 400 }
    );
  }

  let previousSha = "";
  try {
    if (await trackedChanges()) {
      return NextResponse.json(
        { error: "You have local edits to Nextdraft's source files. Commit or stash them, then update from Terminal with ./update.sh." },
        { status: 409 }
      );
    }
    previousSha = await git(["rev-parse", "HEAD"]);
    await git(["fetch", "--no-tags", "--quiet", UPSTREAM_URL, "main"]);
    const fetched = await git(["rev-parse", "FETCH_HEAD"]);
    if (fetched !== expectedSha) {
      return NextResponse.json(
        { error: `Upstream changed since you reviewed it (now ${fetched.slice(0, 7)}). Check for updates again.` },
        { status: 409 }
      );
    }
    try {
      await git(["merge-base", "--is-ancestor", previousSha, fetched]);
    } catch {
      return NextResponse.json(
        { error: "The upstream release is not a fast-forward of your installed version. Update from Terminal with ./update.sh." },
        { status: 409 }
      );
    }

    const lockBefore = await git(["rev-parse", `${previousSha}:package-lock.json`]).catch(() => "");
    const lockAfter = await git(["rev-parse", `${fetched}:package-lock.json`]).catch(() => "");
    await git(["merge", "--ff-only", "--quiet", fetched]);

    let installedDeps = false;
    if (lockBefore !== lockAfter) {
      try {
        await execFileAsync("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], {
          cwd: process.cwd(),
          timeout: 300_000,
        });
        installedDeps = true;
      } catch (installErr) {
        // Roll back to the version that was working.
        await git(["reset", "--keep", previousSha]).catch(() => {});
        await execFileAsync("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], {
          cwd: process.cwd(),
          timeout: 300_000,
        }).catch(() => {});
        throw new Error(
          `Dependency install failed, so the update was rolled back to ${previousSha.slice(0, 7)} (${
            installErr instanceof Error ? installErr.message.split("\n")[0] : "npm ci failed"
          })`
        );
      }
    }

    const newSha = await git(["rev-parse", "--short", "HEAD"]);
    return NextResponse.json({
      ok: true,
      localSha: newSha,
      previousSha: previousSha.slice(0, 7),
      installedDeps,
      message: `Updated ${previousSha.slice(0, 7)} → ${newSha}${installedDeps ? " and reinstalled packages from the lockfile" : ""}. Restart Nextdraft to use it.`,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Could not apply the update";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
