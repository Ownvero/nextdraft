#!/usr/bin/env node
// Cross-platform Nextdraft setup: Windows, Linux, macOS (Apple silicon and Intel).
//   Windows:      double-click setup.cmd   (or: node scripts\setup.mjs)
//   macOS/Linux:  ./setup.sh               (or: node scripts/setup.mjs)
// Options: --no-shortcut  skip the desktop shortcut / Mac app.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
if (process.platform !== "win32") process.umask(0o077);

const isWin = process.platform === "win32";
const isMac = process.platform === "darwin";
const noShortcut = process.argv.includes("--no-shortcut");

console.log("\nNextdraft Setup\n====================");

// 1. Node.js version (matches package.json engines)
const [major, minor] = process.versions.node.split(".").map(Number);
if (!((major === 22 && minor >= 12) || major === 24 || major >= 26)) {
  console.error(`[x] Node.js 24 LTS is recommended (22.12+ also works). Found ${process.versions.node}. Install it from https://nodejs.org`);
  process.exit(1);
}
console.log(`[ok] Node.js ${process.version} (${process.platform}/${process.arch})`);

// 2. npm packages, without running any package install scripts
function npm(args) {
  // Windows ships npm as a .cmd shim; run npm's JS entry point directly.
  const npmCli = path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
  const [cmd, cmdArgs] = isWin && fs.existsSync(npmCli) ? [process.execPath, [npmCli, ...args]] : ["npm", args];
  return spawnSync(cmd, cmdArgs, { stdio: "inherit", windowsHide: true });
}
console.log("\nInstalling dependencies...");
const install = npm(["ci", "--ignore-scripts", "--no-audit", "--no-fund"]);
if (install.status !== 0) {
  console.error("[x] Installing dependencies failed (see the npm error above). Fix that and run setup again.");
  process.exit(1);
}

// 3. Starter Brand Brain files (never overwrites yours)
const brain = path.join(root, "data", "brain");
const templates = path.join(root, "data", "brain-templates");
fs.mkdirSync(brain, { recursive: true });
if (fs.existsSync(templates) && !fs.readdirSync(brain).some((f) => f.endsWith(".md"))) {
  for (const f of fs.readdirSync(templates).filter((f) => f.endsWith(".md"))) {
    const dest = path.join(brain, f);
    if (!fs.existsSync(dest)) fs.copyFileSync(path.join(templates, f), dest);
  }
  console.log("[ok] Seeded starter Brand Brain files in data/brain/");
}

// 4. Optional local tools
function onPath(bin) {
  const exts = isWin ? (process.env.PATHEXT || ".COM;.EXE;.BAT;.CMD").split(";") : [""];
  const extra = isWin
    ? [process.env.APPDATA && path.join(process.env.APPDATA, "npm"), path.join(os.homedir(), ".local", "bin")]
    : [path.join(os.homedir(), ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin"];
  const dirs = [...extra, ...(process.env.PATH || process.env.Path || "").split(path.delimiter)].filter(Boolean);
  return dirs.some((dir) => exts.some((ext) => {
    try {
      return fs.statSync(path.join(dir, bin + ext)).isFile();
    } catch {
      return false;
    }
  }));
}
const hint = (mac, win, linux) => (isMac ? mac : isWin ? win : linux);
const then = isWin ? ";" : " &&";
const tools = [
  ["claude", "Claude CLI (eligible Claude plan)", `npm i -g @anthropic-ai/claude-code${then} claude login`],
  ["codex", "Codex CLI (eligible ChatGPT plan)", `npm i -g @openai/codex${then} codex login`],
  ["agy", "Antigravity CLI (eligible Google account)", "see Google Antigravity's CLI install page"],
  ["ffmpeg", "FFmpeg (video editing & frame extraction)", hint("brew install ffmpeg", "winget install Gyan.FFmpeg", "sudo apt install ffmpeg")],
  ["ffprobe", "FFprobe (video validation)", "included with FFmpeg"],
  ["yt-dlp", "yt-dlp (reference video & research)", hint("brew install yt-dlp", "winget install yt-dlp.yt-dlp", "sudo apt install yt-dlp")],
  ["whisper-cli", "whisper-cpp (local transcription)", hint("brew install whisper-cpp", "whisper-cli.exe from the whisper.cpp releases page", "build whisper.cpp and put whisper-cli on PATH")],
  [isWin ? "py" : "python3", "Python 3 (Gmail watcher & video inspector)", hint("brew install python", "install from python.org (tick \"Add to PATH\")", "sudo apt install python3")],
  ["cloudflared", "cloudflared (1-click local MP4 -> Instagram Reels)", hint("brew install cloudflared", "winget install Cloudflare.cloudflared", "Cloudflare's Linux packages")],
];
if (process.platform === "linux") {
  tools.push(["bwrap", "Bubblewrap (Cutter sandbox)", "sudo apt install bubblewrap"]);
  tools.push(["socat", "socat (Claude Code sandbox)", "sudo apt install socat"]);
  tools.push(["zenity", "zenity (file picker)", "sudo apt install zenity"]);
}
console.log("\nChecking optional local tools:");
for (const [bin, label, how] of tools) {
  console.log(onPath(bin) ? `  [ok] ${label}` : `  [--] ${label} (optional: ${how})`);
}
if (isWin) {
  console.log("\n  Note: Cutter (autonomous editing) needs the AI CLI's sandbox, which native Windows");
  console.log("  doesn't have. Everything else works; run Nextdraft inside WSL2 if you want Cutter.");
}

// 5. A way to open the studio like an app
function windowsShortcut() {
  // Paths go in as environment variables so nothing is parsed as PowerShell.
  const script = [
    "$shell = New-Object -ComObject WScript.Shell",
    "foreach ($dir in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {",
    "  $lnk = $shell.CreateShortcut((Join-Path $dir 'Nextdraft.lnk'))",
    "  $lnk.TargetPath = $env:ND_NODE",
    "  $lnk.Arguments = '\"' + $env:ND_LAUNCH + '\"'",
    "  $lnk.WorkingDirectory = $env:ND_ROOT",
    "  $lnk.Description = 'Open Nextdraft'",
    "  $lnk.Save()",
    "}",
  ].join("\n");
  return spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    stdio: "inherit",
    windowsHide: true,
    env: { ...process.env, ND_NODE: process.execPath, ND_LAUNCH: path.join(root, "scripts", "launch.mjs"), ND_ROOT: root },
  }).status === 0;
}

function linuxShortcut() {
  const dir = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share"), "applications");
  fs.mkdirSync(dir, { recursive: true });
  // Desktop Entry spec: quote arguments, escape " ` $ \ inside, and double %.
  const q = (s) => `"${s.replace(/(["`$\\])/g, "\\$1").replace(/%/g, "%%")}"`;
  const entry = [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Nextdraft",
    "Comment=Open the Nextdraft studio",
    `Exec=${q(process.execPath)} ${q(path.join(root, "scripts", "launch.mjs"))}`,
    `Path=${root}`,
    `Icon=${path.join(root, "public", "nextdraft-icon.png")}`,
    "Terminal=true",
    "Categories=AudioVideo;Office;",
    "",
  ].join("\n");
  fs.writeFileSync(path.join(dir, "nextdraft.desktop"), entry, { mode: 0o644 });
  return true;
}

if (!noShortcut) {
  console.log("");
  if (isMac) {
    if (onPath("swiftc") && fs.existsSync("scripts/build-mac-app.sh")) {
      console.log("Building native macOS desktop app (Nextdraft.app)...");
      const built = spawnSync("bash", ["scripts/build-mac-app.sh"], { stdio: "inherit" }).status === 0;
      console.log(built ? "[ok] Installed Nextdraft.app (launch from Applications or Spotlight)" : "[--] Skipped Nextdraft.app build (npm run app still works)");
    } else {
      console.log("[--] Swift isn't installed, so no Nextdraft.app (xcode-select --install adds it). npm run app opens the studio in your browser.");
    }
  } else if (isWin) {
    console.log(windowsShortcut() ? "[ok] Added a Nextdraft shortcut to your Desktop and Start menu" : "[--] Couldn't create shortcuts; use npm run app");
  } else {
    try {
      linuxShortcut();
      console.log("[ok] Added Nextdraft to your applications menu");
    } catch {
      console.log("[--] Couldn't add a menu entry; use npm run app");
    }
  }
}

console.log("\nSetup complete.");
console.log(isMac ? "Open Nextdraft from Applications, or run:  npm run app" : isWin ? "Open Nextdraft from the Desktop shortcut, or run:  npm run app" : "Open Nextdraft from your applications menu, or run:  npm run app");
console.log("(npm run dev also works; npm run signin prints the private sign-in link.)");
console.log("\nFirst-time steps:");
console.log("  1. The 3-step Studio Setup Guide opens automatically on first launch.");
console.log("  2. Pick your AI engine (Claude/Codex/Antigravity CLI or API keys) and describe your brand.");
console.log("  3. Link YouTube, Instagram, TikTok, X, or Gmail in Plugins (see docs/CONNECT_SOCIALS.md).\n");
