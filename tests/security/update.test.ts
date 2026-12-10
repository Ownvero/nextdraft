import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { GET, POST } from "@/app/api/update/route";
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
  process.chdir(studioDir);
  process.env.HOME = originalHome;
  process.env.PATH = originalPath;
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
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
  fs.writeFileSync(path.join(bin, "npm"), `#!/bin/sh
printf '%s\n' "$*" >> data/install-attempts
grep -q '"version":"1.0.0"' package-lock.json
`, { mode: 0o700 });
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
