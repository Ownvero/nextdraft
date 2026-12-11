#!/usr/bin/env node
// CI smoke test, run after `npm run build` on every OS: starts the production
// server, proves it with the launcher's probe handshake, and checks that an
// authenticated API call works and an unauthenticated one is refused.
import { spawn, execFile } from "node:child_process";
import crypto from "node:crypto";
import path from "node:path";
import { ensureSessionToken } from "./session-token.mjs";

const port = 3123;
const base = `http://127.0.0.1:${port}`;
const token = ensureSessionToken();
const next = path.join("node_modules", "next", "dist", "bin", "next");
const server = spawn(process.execPath, [next, "start", "-H", "127.0.0.1", "-p", String(port)], { stdio: "inherit" });
const stop = () => {
  if (process.platform === "win32") execFile("taskkill", ["/pid", String(server.pid), "/T", "/F"], () => {});
  else server.kill("SIGTERM");
};

async function probe() {
  const challenge = crypto.randomBytes(16).toString("hex");
  const expected = crypto.createHmac("sha256", token).update(`nextdraft-wrapper-probe:${challenge}`).digest("hex");
  try {
    const res = await fetch(`${base}/api/session/probe?challenge=${challenge}`, { signal: AbortSignal.timeout(2000) });
    return res.headers.get("x-nextdraft-wrapper-proof") === expected;
  } catch {
    return false;
  }
}

let ok = false;
try {
  for (let i = 0; i < 120 && !ok; i++) {
    await new Promise((r) => setTimeout(r, 500));
    ok = await probe();
  }
  if (!ok) throw new Error("server never answered the probe");
  const denied = await fetch(`${base}/api/cli-status`);
  if (denied.status !== 401 && denied.status !== 403) throw new Error(`unauthenticated call returned ${denied.status}`);
  const res = await fetch(`${base}/api/cli-status`, { headers: { "x-nextdraft-token": token } });
  const body = await res.json();
  if (!res.ok || body.platform !== process.platform) throw new Error(`cli-status failed: ${res.status}`);
  console.log(`smoke ok on ${process.platform}/${process.arch}: ffmpeg=${body.ffmpeg} python3=${body.python3}`);
} catch (err) {
  console.error(`smoke FAILED: ${err.message}`);
  process.exitCode = 1;
} finally {
  stop();
}
