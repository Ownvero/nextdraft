import { mkdir, realpath, rmdir } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { existsSync } from "node:fs";
import { queueUpdate } from "../../../../scripts/restart-update.mjs";
import { execTool } from "../../../lib/platform";
import { latestRelease, NoStableRelease, repository as UPSTREAM_REPO, sourceUrl as UPSTREAM_URL } from "../../../../scripts/install.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SHA_RE = /^[0-9a-f]{40}$/;

async function git(args: string[]): Promise<string> {
  const { stdout } = await execTool("git", args, {
    cwd: process.cwd(),
    timeout: 30_000,
  });
  return stdout.trim();
}

async function isStudioCheckout(): Promise<boolean> {
  try {
    const topLevel = await git(["rev-parse", "--show-toplevel"]);
    return (await realpath(topLevel)) === (await realpath(process.cwd()));
  } catch {
    return false;
  }
}

export async function GET() {
  const repoUrl = `https://github.com/${UPSTREAM_REPO}`;
  if (!(await isStudioCheckout())) {
    return NextResponse.json({
      status: "archive",
      supported: false,
      upToDate: null,
      repoUrl,
      message: "Source archive installation. See the README for archive upgrades.",
    });
  }

  let localSha: string | undefined;
  try {
    const localFullSha = await git(["rev-parse", "HEAD"]);
    if (!SHA_RE.test(localFullSha)) throw new Error("Invalid local commit");
    localSha = localFullSha.slice(0, 7);

    const githubRequest = {
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "Nextdraft-Updater",
      },
      cache: "no-store" as const,
    };
    const upstream = `https://api.github.com/repos/${UPSTREAM_REPO}`;
    const { tag: releaseTag, sha: remoteFullSha, releaseUrl, releaseNotes, publishedAt } = await latestRelease();
    const remoteSha = remoteFullSha.slice(0, 7);
    const checkout = { supported: true, localSha, remoteSha, repoUrl, releaseTag, releaseUrl };
    if (localFullSha === remoteFullSha) {
      return NextResponse.json({ ...checkout, status: "current", upToDate: true });
    }

    const range = `${localFullSha}...${remoteFullSha}`;
    const cmp = await fetch(`${upstream}/compare/${range}`, {
      ...githubRequest,
      signal: AbortSignal.timeout(8000),
    });
    if (!cmp.ok) throw new Error("Could not compare with the stable release");

    const comparison = (await cmp.json()) as {
      status?: string;
      total_commits?: number;
      files?: { filename: string }[];
    };
    // The comparison reports the position of the stable release relative to this checkout.
    if (comparison.status === "behind") {
      return NextResponse.json({ ...checkout, status: "ahead", upToDate: false });
    }
    if (comparison.status === "diverged") {
      return NextResponse.json({ ...checkout, status: "diverged", upToDate: false });
    }
    if (comparison.status !== "ahead") throw new Error("Unexpected comparison result");

    return NextResponse.json({
      ...checkout,
      status: "available",
      upToDate: false,
      remoteFullSha,
      commitCount: comparison.total_commits,
      changedFiles: (comparison.files ?? []).map((file) => file.filename).slice(0, 200),
      compareUrl: `${repoUrl}/compare/${range}`,
      releaseNotes,
      latestDate: publishedAt,
    });
  } catch (err) {
    if (err instanceof NoStableRelease) {
      return NextResponse.json({ status: "waiting", supported: true, upToDate: null, localSha, repoUrl });
    }
    return NextResponse.json({
      status: "error",
      supported: true,
      upToDate: null,
      localSha,
      repoUrl,
      error: "Couldn't verify whether an update is available. Check your connection and try again.",
    });
  }
}

async function trackedChanges(): Promise<string> {
  return git(["status", "--porcelain", "--untracked-files=no"]);
}

async function installDependencies(): Promise<void> {
  await execTool("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], {
    cwd: process.cwd(),
    timeout: 300_000,
  });
}

function activeUploads() {
  return (globalThis as typeof globalThis & {
    __nextdraftPublishing?: Set<string>;
  }).__nextdraftPublishing?.size;
}

/**
 * Applies exactly the upstream commit the user reviewed.
 * Body: { expectedSha: "<40-hex release SHA shown by GET>" }
 * - fetches the latest published tag from the fixed upstream URL (HTTPS, github.com/Ownvero/nextdraft),
 *   regardless of what the local `origin` points at;
 * - refuses unless FETCH_HEAD equals expectedSha and is a fast-forward of HEAD;
 * - refuses if tracked files have local edits;
 * - installs dependencies only from the committed lockfile (npm ci, no
 *   install scripts) and rolls the code back if that fails.
 */
export async function POST(req: Request) {
  if (activeUploads()) {
    return NextResponse.json({ error: "Wait for active uploads to finish before updating." }, { status: 409 });
  }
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

  if (!(await isStudioCheckout())) {
    return NextResponse.json({ error: "Source archive installation. See the README for archive upgrades." }, { status: 409 });
  }

  let updateLock: string | undefined;
  try {
    const lock = path.join(await git(["rev-parse", "--absolute-git-dir"]), "nextdraft-update.lock");
    try {
      await mkdir(lock);
      updateLock = lock;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
      return NextResponse.json({ error: "An update is already active or an interrupted update needs inspection. See the README." }, { status: 409 });
    }

    if (await trackedChanges()) {
      return NextResponse.json(
        { error: "You have local edits to Nextdraft's source files. Back them up and resolve them before checking again." },
        { status: 409 }
      );
    }
    const previousSha = await git(["rev-parse", "HEAD"]);
    const release = await latestRelease();
    if (release.sha !== expectedSha) {
      return NextResponse.json({ error: "The stable release changed. Review the new update before installing." }, { status: 409 });
    }
    await git(["fetch", "--no-tags", "--quiet", UPSTREAM_URL, "refs/tags/" + release.tag]);
    const fetched = await git(["rev-parse", "FETCH_HEAD^{commit}"]);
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
        { error: "The upstream release is not a fast-forward of your installed version. See the upgrade instructions." },
        { status: 409 }
      );
    }

    // A release must never add runtime data or secrets to the tracked tree.
    const privatePaths = await git(["ls-tree", "-r", "--name-only", "-z", fetched, "--", "data", ".env", ".env.local"]);
    if (privatePaths.split("\0").some(file => file && !/^data\/(brain-templates|personas|skills)\/[^/]+\.md$/.test(file))) {
      return NextResponse.json({ error: "Update blocked. The release contains private workspace paths." }, { status: 409 });
    }
    const lockBefore = await git(["rev-parse", `${previousSha}:package-lock.json`]).catch(() => "");
    const lockAfter = await git(["rev-parse", `${fetched}:package-lock.json`]).catch(() => "");
    if (!lockBefore || !lockAfter) {
      return NextResponse.json({ error: "Update blocked. Missing dependency lockfile." }, { status: 409 });
    }
    if (await git(["rev-parse", "HEAD"]) !== previousSha || await trackedChanges()) {
      return NextResponse.json({ error: "Your checkout changed during review. Check for updates again." }, { status: 409 });
    }
    if (activeUploads()) {
      return NextResponse.json({ error: "Wait for active uploads to finish before updating." }, { status: 409 });
    }
    // A running Next server on Windows holds native modules open until it exits.
    if (process.platform === "win32" && lockBefore !== lockAfter && existsSync("node_modules/next/dist/bin/next")) {
      try {
        queueUpdate(path.dirname(lock), previousSha, fetched);
      } catch {
        return NextResponse.json({ error: "Could not queue this update. Restart Nextdraft to finish any pending installation." }, { status: 409 });
      }
      return NextResponse.json({
        ok: true, queued: true, localSha: previousSha.slice(0, 7),
        message: "Update ready. Close the server and reopen the Nextdraft shortcut or run npm run app to finish installation.",
      });
    }
    await git(["merge", "--ff-only", "--no-overwrite-ignore", "--quiet", fetched]);

    let installedDeps = false;
    if (lockBefore !== lockAfter) {
      try {
        await installDependencies();
        installedDeps = true;
      } catch {
        try {
          if (await git(["rev-parse", "HEAD"]) !== fetched) throw new Error("Checkout changed");
          await git(["reset", "--keep", previousSha]);
        } catch {
          return NextResponse.json({ error: `Dependency install failed and code could not be restored to ${previousSha.slice(0, 7)}. Inspect your checkout in Terminal.` }, { status: 500 });
        }
        try {
          await installDependencies();
        } catch {
          return NextResponse.json({ error: `Code was restored to ${previousSha.slice(0, 7)}, but reinstalling its dependencies failed. Run npm ci after resolving the install issue.` }, { status: 500 });
        }
        return NextResponse.json({ error: `Dependency install failed. Restored code and dependencies for ${previousSha.slice(0, 7)}.` }, { status: 500 });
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
  } catch {
    return NextResponse.json({ error: "Could not apply the update. Inspect git status and check for file conflicts or connectivity issues." }, { status: 500 });
  } finally {
    if (updateLock) await rmdir(updateLock).catch(() => {});
  }
}
