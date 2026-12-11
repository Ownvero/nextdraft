import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { sandbox } from "../helpers";

const studio = process.cwd();
const isWin = process.platform === "win32";
// No background maintenance: it changes .git while the tests copy it.
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "maintenance.auto=false", "-c", "gc.auto=0", "-c", "user.name=T", "-c", "user.email=t@example.invalid", ...args], { cwd, encoding: "utf8" }).trim();
const write = (root: string, file: string, text: string) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
};

/** A small stand-in for the published repo. */
function publish(root: string) {
  fs.mkdirSync(root, { recursive: true });
  for (const file of [".gitignore", "scripts/keep-edits.mjs"]) {
    write(root, file, fs.readFileSync(path.join(studio, file), "utf8"));
  }
  write(root, "data/personas/chief.md", "Shipped chief\n");
  write(root, "data/personas/editor.md", "Shipped editor\n");
  write(root, "data/skills/hook-ranker.md", "Shipped skill\n");
  write(root, "app.txt", "v2\n");
  write(root, "setup.sh", "echo setup ran\n");
  write(root, "setup.cmd", "@echo setup ran\r\n");
  git(root, "init", "-q", "-b", "main");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "latest");
}

describe("agent and skill edits", () => {
  let root: string;
  let store: typeof import("@/lib/store");
  beforeAll(async () => {
    ({ root } = sandbox());
    publish(root);
    vi.resetModules();
    store = await import("@/lib/store");
  });

  it("are used, listed, and leave the checkout clean for the updater", () => {
    store.writePersonaFile("chief.md", "My chief");
    store.writeSkillFile("hook-ranker.md", "My skill");
    store.writeSkillFile("mine.md", "New skill");
    expect(store.readPersona("chief")).toBe("My chief");
    expect(store.readPersona("editor")).toBe("Shipped editor\n");
    expect(store.readPersonaFiles().map((f) => [f.name, f.content])).toEqual([
      ["chief", "My chief"], ["editor", "Shipped editor\n"],
    ]);
    expect(store.readSkill("hook-ranker")).toBe("My skill");
    expect(store.readSkillFiles().map((f) => f.name)).toEqual(["hook-ranker", "mine"]);
    expect(git(root, "status", "--porcelain")).toBe("");
  });

  it("go back to following updates when the original text is restored", () => {
    store.writePersonaFile("chief.md", "Shipped chief\r\n");
    expect(fs.existsSync(path.join(root, "data/custom/personas/chief.md"))).toBe(false);
    expect(store.readPersona("chief")).toBe("Shipped chief\n");
  });
});

// Runs the guide's own command, so a typo there fails on the OS it's for.
describe.skipIf(process.platform === "linux")("the guide's one-time update fix", () => {
  const command = fs.readFileSync(path.join(studio, "docs/GETTING_STARTED.md"), "utf8")
    .split(/\r?\n/).map((l) => l.trim())
    .find((l) => l.includes("keep-edits.mjs") && l.startsWith(isWin ? "cd /d" : "cd ~"))!;

  it.each(["ZIP", "Git"])("keeps data and edits for a %s install, and is safe to repeat", (kind) => {
    const { home } = sandbox();
    const upstream = path.join(home, "upstream");
    publish(upstream);
    const app = path.join(home, "Documents", "nextdraft-main");
    fs.cpSync(upstream, app, { recursive: true, filter: (f) => kind === "Git" || path.basename(f) !== ".git" });
    write(app, "app.txt", "v1\n");
    if (kind === "Git") git(app, "commit", "-qam", "old version");
    write(app, "data/personas/chief.md", "My chief\n");
    write(app, "data/db.json", "mine");
    write(app, "data/brain/memory.md", "memory");
    write(app, "data/.session-token", "token");

    for (let i = 0; i < 2; i++) {
      const out = execSync(command.replace("https://github.com/Ownvero/nextdraft.git", `"${upstream}"`), {
        cwd: home, encoding: "utf8", env: { ...process.env, HOME: home, USERPROFILE: home }, stdio: ["ignore", "pipe", "pipe"],
      });
      expect(out).toContain("setup ran");
      const read = (file: string) => fs.readFileSync(path.join(app, file), "utf8").replace(/\r\n/g, "\n");
      expect(read("app.txt")).toBe("v2\n");
      expect(read("data/custom/personas/chief.md")).toBe("My chief\n");
      expect(read("data/personas/chief.md")).toBe("Shipped chief\n");
      expect(fs.readdirSync(path.join(app, "data/custom/personas"))).toEqual(["chief.md"]);
      expect(fs.existsSync(path.join(app, "data/custom/skills"))).toBe(false);
      expect([read("data/db.json"), read("data/brain/memory.md"), read("data/.session-token")]).toEqual(["mine", "memory", "token"]);
      expect(git(app, "status", "--porcelain")).toBe("");
      expect(fs.existsSync(path.join(home, "Documents/nextdraft-data-backup/db.json"))).toBe(true);
    }
  }, 60_000);
});
