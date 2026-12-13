import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/update/route";
import { updateStatusMessage } from "@/lib/update-status";
import { install, latestRelease } from "../../scripts/install.mjs";
import { queueUpdate, finishUpdate } from "../../scripts/restart-update.mjs";
import { sandbox } from "../helpers";

const studioDir = process.cwd();
const originalHome = process.env.HOME;
const originalPath = process.env.PATH;
const originalNpm = process.env.npm_execpath;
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

const published = {
  tag_name: "v1.1.0", draft: false, prerelease: false, published_at: "2026-12-01T00:00:00Z",
  body: "Changes to publishing", target_commitish: "main",
};

function mockPublished(sha: string) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.endsWith("/releases/latest")) return Response.json(published);
    if (url.endsWith("/commits/refs%2Ftags%2Fv1.1.0")) return Response.json({ sha });
    throw new Error("Unexpected URL");
  }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  process.chdir(studioDir);
  process.env.HOME = originalHome;
  process.env.PATH = originalPath;
  if (originalNpm) process.env.npm_execpath = originalNpm;
  else delete process.env.npm_execpath;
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
  { scenario: "Published release has newer commits", comparison: "ahead", status: "available", upToDate: false },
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
      : Response.json(published))
    .mockResolvedValueOnce(Response.json({ sha: remoteSha }))
    .mockResolvedValueOnce(comparison === "failed"
      ? new Response(null, { status: 503 })
      : Response.json({ status: comparison, total_commits: 1, files: [{ filename: "README.md" }] }));
  vi.stubGlobal("fetch", fetch);

  const result = await (await GET()).json();
  expect(result).toMatchObject({ status, upToDate, localSha: localSha.slice(0, 7) });
  expect(updateStatusMessage(result).includes("You're up to date")).toBe(status === "current");
  if (status === "available") {
    expect(result).toMatchObject({ remoteFullSha: remoteSha, releaseTag: published.tag_name, releaseNotes: published.body, commitCount: 1, changedFiles: ["README.md"] });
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
  git(upstream, "tag", "-a", "v1.1.0", "-m", "Annotated release");
  mockPublished(incoming);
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

it.each([
  { draft: true }, { prerelease: true }, { tag_name: "v1.1.0-beta" },
  { tag_name: "refs/heads/main" }, { tag_name: "v1.0.0" }, { tag_name: "v1.1.0\ninvalid" },
])("refuses invalid or incompatible release metadata %j", async (change) => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ ...published, ...change }));
  vi.stubGlobal("fetch", fetch);
  await expect(latestRelease()).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("installs a verified tag then updates to another while preserving local data", async () => {
  const { root, home } = sandbox();
  tempDir = path.dirname(root);
  const upstream = path.join(home, "test-release");
  fs.mkdirSync(upstream);
  git(upstream, "init", "-b", "main");
  git(upstream, "config", "user.name", "Updater Test");
  git(upstream, "config", "user.email", "updater@example.invalid");
  git(home, "config", "--global", `url.${upstream}.insteadOf`, "https://github.com/Ownvero/nextdraft.git");
  fs.mkdirSync(path.join(upstream, "scripts"));
  fs.writeFileSync(path.join(upstream, ".gitignore"), "data/\n");
  fs.writeFileSync(path.join(upstream, "package-lock.json"), '{"lockfileVersion":3}\n');
  fs.writeFileSync(path.join(upstream, "scripts/setup.mjs"), 'import fs from "node:fs"; fs.mkdirSync("data");');
  fs.writeFileSync(path.join(upstream, "version"), "1");
  git(upstream, "add", ".");
  git(upstream, "commit", "-m", "First release");
  git(upstream, "tag", "v1.1.0");
  const old = git(upstream, "rev-parse", "HEAD");
  mockPublished(old);
  process.chdir(root);
  const destination = path.join(root, "fresh install");
  await install(destination, true);
  await expect(install(destination, true)).rejects.toThrow("already exists");
  expect(git(destination, "rev-parse", "HEAD")).toBe(old);
  process.chdir(destination);
  const local = path.join(destination, "data/db.json");
  fs.writeFileSync(local, "private");
  fs.writeFileSync(path.join(upstream, "version"), "2");
  git(upstream, "commit", "-am", "Next release");
  const next = git(upstream, "rev-parse", "HEAD");
  mockPublished(next);
  // Tag has not moved yet, so the downloaded commit does not match.
  expect((await apply(next)).status).toBe(409);
  git(upstream, "tag", "-f", "v1.1.0");
  expect((await apply(old)).status).toBe(409);
  fs.writeFileSync("version", "my changes");
  expect((await apply(next)).status).toBe(409);
  expect(fs.readFileSync("version", "utf8")).toBe("my changes");
  git(destination, "restore", "version");
  expect((await apply(next)).status).toBe(200);
  expect(git(destination, "rev-parse", "HEAD")).toBe(next);
  fs.mkdirSync(path.join(upstream, "data"));
  fs.writeFileSync(path.join(upstream, "data/db.json"), "never install");
  git(upstream, "add", "-f", "data/db.json");
  git(upstream, "commit", "-m", "Invalid release");
  git(upstream, "tag", "-f", "v1.1.0");
  const invalid = git(upstream, "rev-parse", "HEAD");
  mockPublished(invalid);
  expect((await apply(invalid)).status).toBe(409);
  expect(git(destination, "rev-parse", "HEAD")).toBe(next);
  expect(fs.readFileSync(local, "utf8")).toBe("private");
});

it.each([true, false])("completes a queued Windows update at startup (npm succeeds: %s)", async (success) => {
  const { root, home } = sandbox();
  tempDir = path.dirname(root);
  process.chdir(root);
  git(root, "init", "-b", "main");
  git(root, "config", "user.name", "Updater Test");
  git(root, "config", "user.email", "updater@example.invalid");
  fs.writeFileSync("version", "1");
  git(root, "add", "version");
  git(root, "commit", "-m", "Old");
  const previous = git(root, "rev-parse", "HEAD");
  git(root, "switch", "-c", "release");
  fs.writeFileSync("version", "2");
  git(root, "commit", "-am", "Release");
  const incoming = git(root, "rev-parse", "HEAD");
  git(root, "switch", "main");
  fs.writeFileSync("data/private", "mine");
  process.env.npm_execpath = path.join(home, "npm-cli.js");
  fs.writeFileSync(process.env.npm_execpath, `
    const fs = require("node:fs");
    if (!process.argv.includes("--ignore-scripts")) process.exit(1);
    if (!${success} && fs.readFileSync("version", "utf8") === "2") process.exit(1);
  `);
  queueUpdate(".git", previous, incoming);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("No network")));
  await finishUpdate();
  expect(git(root, "rev-parse", "HEAD")).toBe(previous);
  mockPublished(incoming);
  await finishUpdate();
  expect(git(root, "rev-parse", "HEAD")).toBe(success ? incoming : previous);
  expect(fs.readFileSync("data/private", "utf8")).toBe("mine");
  expect(fs.existsSync(".git/nextdraft-pending.json")).toBe(false);
  expect(fs.existsSync(".git/nextdraft-update.lock")).toBe(false);
});

it("defers updates until active uploads have finished", async () => {
  vi.stubGlobal("__nextdraftPublishing", new Set(["youtube"]));
  const response = await apply("a".repeat(40));
  expect(response.status).toBe(409);
  expect((await response.json()).error).toContain("active uploads");
});
