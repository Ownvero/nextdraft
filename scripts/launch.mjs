#!/usr/bin/env node
// Opens Nextdraft in your browser, signed in. Works on Windows, Linux and
// macOS: starts the local server if it isn't running, waits for it, then
// opens the private sign-in link. Keep this window open while you use the
// studio; closing it (or Ctrl+C) stops the server.
//
//   npm run app            (or double-click the Nextdraft shortcut setup made)
import { spawn, execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ensureSessionToken } from "./session-token.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
const port = Number(process.env.PORT || 3000);
const base = `http://127.0.0.1:${port}`;

if (!fs.existsSync(path.join(root, "node_modules", "next"))) {
  console.error("Dependencies aren't installed yet. Run setup first (setup.cmd on Windows, ./setup.sh on Mac/Linux).");
  process.exit(1);
}

const token = ensureSessionToken(root);

// Same handshake as the Mac app: only a server holding our token can answer,
// so the sign-in link is never handed to some other program on this port.
async function isOurServer() {
  const challenge = crypto.randomBytes(16).toString("hex");
  const expected = crypto.createHmac("sha256", token).update(`nextdraft-wrapper-probe:${challenge}`).digest("hex");
  try {
    const res = await fetch(`${base}/api/session/probe?challenge=${challenge}`, {
      redirect: "manual",
      signal: AbortSignal.timeout(1500),
    });
    return res.status === 200 && res.headers.get("x-nextdraft-wrapper-proof") === expected;
  } catch {
    return false;
  }
}

async function portInUse() {
  try {
    await fetch(base, { redirect: "manual", signal: AbortSignal.timeout(1500) });
    return true;
  } catch {
    return false;
  }
}

function openBrowser(url) {
  // NEXTDRAFT_NO_BROWSER=1: headless use (CI); don't open or print the link.
  if (process.env.NEXTDRAFT_NO_BROWSER === "1") return Promise.resolve();
  // No shell: the URL is passed as a single argument.
  const [cmd, args] =
    process.platform === "win32"
      ? ["rundll32.exe", ["url.dll,FileProtocolHandler", url]]
      : process.platform === "darwin"
        ? ["open", [url]]
        : ["xdg-open", [url]];
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true }, (err) => {
      if (err) console.log(`\n  Open this link in your browser (keep it private):\n  ${url}\n`);
      resolve();
    });
  });
}

const signInUrl = `http://localhost:${port}/?nd_token=${token}`;

if (await isOurServer()) {
  console.log("Nextdraft is already running. Opening it in your browser...");
  await openBrowser(signInUrl);
  process.exit(0);
}
if (await portInUse()) {
  const other = process.platform === "win32" ? "$env:PORT=3100; npm run app" : "PORT=3100 npm run app";
  console.error(`Port ${port} is used by another program (or another Nextdraft copy). Close it, or use another port: ${other}`);
  process.exit(1);
}

if (process.platform === "win32") {
  const { finishUpdate } = await import("./restart-update.mjs");
  await finishUpdate();
}

console.log("Starting Nextdraft... (keep this window open while you use it)");
const next = path.join(root, "node_modules", "next", "dist", "bin", "next");
const server = spawn(process.execPath, [next, "dev", "-H", "127.0.0.1", "-p", String(port)], {
  stdio: ["ignore", "inherit", "inherit"],
  env: process.env,
  windowsHide: false,
});

const stop = () => {
  if (server.exitCode !== null) return;
  // Windows has no signals for process trees: end Next and its workers.
  if (process.platform === "win32") execFile("taskkill", ["/pid", String(server.pid), "/T", "/F"], { windowsHide: true }, () => {});
  else server.kill("SIGTERM");
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
process.on("SIGHUP", stop);
server.on("exit", (code) => process.exit(code ?? 0));

for (let i = 0; i < 240; i++) {
  await new Promise((r) => setTimeout(r, 500));
  if (server.exitCode !== null) break;
  if (await isOurServer()) {
    console.log("\nNextdraft is ready. Opening your browser...\n");
    openBrowser(signInUrl);
    break;
  }
  if (i === 239) console.error("Nextdraft didn't start within two minutes. Check the messages above.");
}
