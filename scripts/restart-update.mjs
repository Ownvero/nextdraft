// Windows cannot replace Next's native DLLs while the studio is using them.
// A reviewed update that changes packages finishes at the next launcher start.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { latestRelease } from "./install.mjs";

const filename = "nextdraft-pending.json";
const validSha = /^[0-9a-f]{40}$/;

export function queueUpdate(gitDir, previous, incoming) {
  fs.writeFileSync(path.join(gitDir, filename), JSON.stringify({ previous, incoming }), {
    flag: "wx", mode: 0o600,
  });
}

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8", windowsHide: true, timeout: 30000 }).trim();
}

function installDependencies() {
  const npm = process.env.npm_execpath || path.join(path.dirname(process.execPath), "node_modules/npm/bin/npm-cli.js");
  execFileSync(process.execPath, [npm, "ci", "--ignore-scripts", "--no-audit", "--no-fund"], {
    stdio: "inherit", windowsHide: true, timeout: 300000,
  });
}

export async function finishUpdate() {
  // Avoid starting Git and avoid following any marker in an archive installation.
  if (!fs.existsSync(".git")) return;
  const dir = fs.statSync(".git").isDirectory() ? ".git" : git("rev-parse", "--absolute-git-dir");
  const file = path.join(dir, filename);
  if (!fs.existsSync(file)) return;
  const lock = path.join(dir, "nextdraft-update.lock");
  try {
    fs.mkdirSync(lock);
  } catch {
    console.warn("An update lock already exists. Check the recovery instructions in docs/UPDATES.md.");
    return;
  }
  let applying = false;
  try {
    const { previous, incoming } = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!validSha.test(previous) || !validSha.test(incoming)) throw new Error("Invalid pending update.");
    const release = await latestRelease().catch(() => null);
    if (!release) {
      console.warn("Offline or unable to verify update. It will retry on your next launch.");
      return;
    }
    if (release.sha !== incoming || git("rev-parse", "HEAD") !== previous ||
        git("status", "--porcelain", "--untracked-files=no")) {
      fs.unlinkSync(file);
      console.warn("The release or your copy changed. Review the update in Nextdraft again.");
      return;
    }
    git("merge-base", "--is-ancestor", previous, incoming);
    console.log("Finishing the approved Nextdraft update…");
    applying = true;
    git("merge", "--ff-only", "--no-overwrite-ignore", "--quiet", incoming);
    fs.unlinkSync(file);
    try {
      installDependencies();
    } catch {
      if (git("rev-parse", "HEAD") !== incoming) throw new Error("Checkout changed. Inspect git status.");
      git("reset", "--keep", previous);
      installDependencies();
      console.warn("The update failed. Restored the previous version.");
    }
  } catch (err) {
    // Let the current version open if no changes were made. Do not blindly
    // start mixed code and dependencies after an interrupted installation.
    if (applying) throw err;
    console.warn("Update postponed. Review the pending update in docs/UPDATES.md.");
  } finally {
    fs.rmdirSync(lock);
  }
}
