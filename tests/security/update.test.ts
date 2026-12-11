import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/update/route";
import { updateStatusMessage } from "@/lib/update-status";
import { sandbox } from "../helpers";

const studioDir = process.cwd();
const originalHome = process.env.HOME;
const originalPath = process.env.PATH;
let tempDir: string | undefined;

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function apply(expectedSha: string) {
  return POST(new Request("http://localhost:3000/api/update", {
    method: "POST",
    body: JSON.stringify({ expectedSha }),
  }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  process.chdir(studioDir);
  process.env.HOME = originalHome;
  process.env.PATH = originalPath;
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
});

it("reports that an archive cannot be checked and never marks it up to date", async () => {
  const { root } = sandbox();
  tempDir = path.dirname(root);
  process.chdir(root);
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);

  const result = await (await GET()).json();
  expect(result).toMatchObject({ status: "archive", supported: false, upToDate: null });
  expect(updateStatusMessage(result)).toBe("Automatic updates are unavailable for this source archive.");
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  { scenario: "matching HEAD", comparison: "matching", status: "current", upToDate: true },
  { scenario: "GitHub main has newer commits", comparison: "ahead", status: "available", upToDate: false },
  { scenario: "local checkout has newer commits", comparison: "behind", status: "ahead", upToDate: false },
  { scenario: "histories diverged", comparison: "diverged", status: "diverged", upToDate: false },
  { scenario: "GitHub is unavailable", comparison: "unavailable", status: "error", upToDate: null },
  { scenario: "commit comparison fails", comparison: "failed", status: "error", upToDate: null },
])("reports $scenario accurately", async ({ comparison, status, upToDate }) => {
  const { root } = sandbox();
  tempDir = path.dirname(root);
  git(root, "init", "-b", "main");
  git(root, "-c", "user.name=Updater Test", "-c", "user.email=updater@example.invalid",
    "commit", "--allow-empty", "-m", "Local version");
  const localSha = git(root, "rev-parse", "HEAD");
  const remoteSha = comparison === "matching" ? localSha : "a".repeat(40);
  process.chdir(root);

  const fetch = vi.fn()
    .mockResolvedValueOnce(comparison === "unavailable"
      ? new Response(null, { status: 403 })
      : Response.json({ sha: remoteSha }))
    .mockResolvedValueOnce(comparison === "failed"
      ? new Response(null, { status: 503 })
      : Response.json({ status: comparison, total_commits: 1, files: [{ filename: "README.md" }] }));
  vi.stubGlobal("fetch", fetch);

  const result = await (await GET()).json();
  expect(result).toMatchObject({ status, upToDate, localSha: localSha.slice(0, 7) });
  expect(updateStatusMessage(result).includes("You're up to date")).toBe(status === "current");
  if (status === "available") {
    expect(result).toMatchObject({ remoteFullSha: remoteSha, commitCount: 1, changedFiles: ["README.md"] });
  } else {
    expect(result).not.toHaveProperty("remoteFullSha");
  }
});

it("preserves local data and restores previous code and dependencies when an update install fails", async () => {
  const { root, home } = sandbox();
  tempDir = path.dirname(root);
  const upstream = path.join(tempDir, "upstream");
  fs.mkdirSync(upstream);
  git(upstream, "init", "-b", "main");
  git(upstream, "config", "user.name", "Updater Test");
  git(upstream, "config", "user.email", "updater@example.invalid");
  fs.writeFileSync(path.join(upstream, ".gitignore"), "data/\n");
  fs.writeFileSync(path.join(upstream, "package-lock.json"), '{"lockfileVersion":3,"version":"1.0.0"}\n');
  git(upstream, "add", ".");
  git(upstream, "commit", "-m", "Previous version");
  fs.rmdirSync(path.join(root, "data"));
  git(tempDir, "clone", upstream, root);
  const previous = git(root, "rev-parse", "HEAD");
  const data = path.join(root, "data", "db.json");
  fs.mkdirSync(path.dirname(data), { recursive: true });
  fs.writeFileSync(data, "local project\n");
  const archive = path.join(root, "archive");
  fs.mkdirSync(archive);
  process.chdir(archive);
  expect(await (await GET()).json()).toMatchObject({ supported: false });
  process.chdir(root);

  fs.writeFileSync(path.join(upstream, "package-lock.json"), '{"lockfileVersion":3,"version":"2.0.0"}\n');
  git(upstream, "add", "package-lock.json");
  git(upstream, "commit", "-m", "Updated version");
  const incoming = git(upstream, "rev-parse", "HEAD");
  git(home, "config", "--global", `url.${upstream}.insteadOf`, "https://github.com/Ownvero/nextdraft.git");

  const lock = path.join(root, ".git", "nextdraft-update.lock");
  fs.mkdirSync(lock);
  expect((await apply(incoming)).status).toBe(409);
  fs.rmdirSync(lock);

  const bin = path.join(tempDir, "bin");
  fs.mkdirSync(bin);
  if (process.platform === "win32") {
    // On Windows the updater runs npm's JS entry point (npm_execpath) directly.
    const fakeNpm = path.join(bin, "npm-cli.js");
    fs.writeFileSync(fakeNpm, `const fs = require("node:fs");
fs.appendFileSync("data/install-attempts", process.argv.slice(2).join(" ") + "\\n");
process.exit(fs.readFileSync("package-lock.json", "utf8").includes('"version":"1.0.0"') ? 0 : 1);
`);
    process.env.npm_execpath = fakeNpm;
  } else {
    fs.writeFileSync(path.join(bin, "npm"), `#!/bin/sh
printf '%s\n' "$*" >> data/install-attempts
grep -q '"version":"1.0.0"' package-lock.json
`, { mode: 0o700 });
  }
  process.env.PATH = `${bin}${path.delimiter}${originalPath}`;

  const response = await apply(incoming);
  expect(response.status).toBe(500);
  expect(await response.json()).toMatchObject({ error: `Dependency install failed. Restored code and dependencies for ${previous.slice(0, 7)}.` });
  expect(git(root, "rev-parse", "HEAD")).toBe(previous);
  expect(fs.readFileSync(data, "utf8")).toBe("local project\n");
  expect(fs.readFileSync(path.join(root, "data", "install-attempts"), "utf8").trim().split("\n")).toEqual([
    "ci --ignore-scripts --no-audit --no-fund",
    "ci --ignore-scripts --no-audit --no-fund",
  ]);
  expect(fs.existsSync(lock)).toBe(false);
});
