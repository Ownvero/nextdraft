#!/usr/bin/env node
// Standalone release installer. Uses only Node built-ins until setup runs.
// The updater imports the same release lookup to keep all installation paths consistent.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const repository = "Ownvero/nextdraft";
export const sourceUrl = "https://github.com/" + repository + ".git";
const releaseTag = /^v(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})$/;

async function github(endpoint) {
  const response = await fetch("https://api.github.com/repos/" + repository + endpoint, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "Nextdraft-Updater" },
    signal: AbortSignal.timeout(10000),
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) throw new Error("GitHub could not verify the release. Check your connection or try again later.");
  return response.json();
}

export class NoStableRelease extends Error {}

export async function latestRelease() {
  const release = await github("/releases/latest");
  const tag = release.tag_name;
  const parsed = typeof tag === "string" && releaseTag.exec(tag);
  if (!parsed || release.draft !== false || release.prerelease !== false || !release.published_at) {
    throw new Error("The published release is invalid. No changes made.");
  }
  // v1.0 predates the cross-platform updater. Never bootstrap a new install into it.
  if (Number(parsed[1]) < 1 || (Number(parsed[1]) === 1 && Number(parsed[2]) < 1)) {
    throw new NoStableRelease("No stable release with cross-platform updates is available yet.");
  }
  // target_commitish may be a moving branch. Resolve the fully qualified tag instead.
  const { sha } = await github("/commits/refs%2Ftags%2F" + tag);
  if (typeof sha !== "string" || !/^[0-9a-f]{40}$/.test(sha)) throw new Error("Invalid release commit.");
  return {
    tag, sha,
    releaseUrl: "https://github.com/" + repository + "/releases/tag/" + tag,
    releaseNotes: typeof release.body === "string" ? release.body.trim().slice(0, 2000) : "",
    publishedAt: String(release.published_at),
  };
}

function run(cmd, args, cwd, capture = false) {
  const result = spawnSync(cmd, args, {
    cwd, encoding: "utf8", stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit",
    windowsHide: true, shell: false,
  });
  if (result.error || result.status !== 0) throw new Error(cmd + " failed. Check its installation and the messages above.");
  return result.stdout?.trim();
}

export async function install(destination, noShortcut = false) {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (!((major === 22 && minor >= 12) || major === 24 || major >= 26)) {
    throw new Error("Install Node.js 24 LTS first.");
  }
  if (fs.existsSync(destination)) throw new Error("Folder already exists. Use Software Updates or choose a new folder.");
  run("git", ["--version"], process.cwd());
  const { tag, sha } = await latestRelease();
  // Exclusive creation prevents overwriting an existing folder, even if a second installer started.
  fs.mkdirSync(destination, { mode: 0o700 });
  console.log("Installing Nextdraft " + tag + " into " + destination);
  // Keep full history for merge-base checks on future updates. Do not use a shallow clone.
  run("git", ["init", "-q", "-b", "main"], destination);
  run("git", ["remote", "add", "origin", sourceUrl], destination);
  run("git", ["fetch", "--no-tags", sourceUrl, "refs/tags/" + tag], destination);
  if (run("git", ["rev-parse", "FETCH_HEAD^{commit}"], destination, true) !== sha) {
    throw new Error("The release changed during download. Setup stopped.");
  }
  run("git", ["checkout", "-q", "-B", "main", sha], destination);
  run(process.execPath, ["scripts/setup.mjs", ...(noShortcut ? ["--no-shortcut"] : [])], destination);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const args = process.argv.slice(2);
  const destination = args.find(arg => !arg.startsWith("--")) || path.join(os.homedir(), "Nextdraft");
  install(path.resolve(destination), args.includes("--no-shortcut")).catch(err => {
    console.error("Nextdraft setup stopped. " + err.message);
    process.exitCode = 1;
  });
}
