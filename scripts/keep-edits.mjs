#!/usr/bin/env node
// Older versions saved agent and skill edits over the shipped files, which
// blocks updates. This copies edited ones to data/custom/, where the app now
// keeps them. Used by the one-time fix in docs/GETTING_STARTED.md, between
// `git fetch` and `git reset --hard FETCH_HEAD`. Safe to run again.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const git = (...args) => spawnSync("git", args, { encoding: "utf8", windowsHide: true });
const normalize = (text) => text.replace(/\r\n/g, "\n");

if (git("rev-parse", "--verify", "FETCH_HEAD").status !== 0) {
  console.error("[x] Download the latest version first (git fetch).");
  process.exit(1);
}
for (const folder of ["personas", "skills"]) {
  const dir = path.join("data", folder);
  if (!fs.existsSync(dir)) continue;
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith(".md"))) {
    const mine = fs.readFileSync(path.join(dir, name), "utf8");
    // Unedited if it matches the installed version (Git installs) or the latest one.
    const shipped = ["HEAD", "FETCH_HEAD"].map((ref) => git("show", `${ref}:data/${folder}/${name}`));
    if (shipped.some((r) => r.status === 0 && normalize(r.stdout) === normalize(mine))) continue;
    const custom = path.join("data", "custom", folder, name);
    if (fs.existsSync(custom)) continue;
    fs.mkdirSync(path.dirname(custom), { recursive: true });
    fs.writeFileSync(custom, mine);
    console.log(`[ok] Kept your edited ${folder}/${name}`);
  }
}
