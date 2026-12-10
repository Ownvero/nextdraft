import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// Shares ONE approved media file with an external service (Instagram's
// servers fetch Reels by URL). A dedicated process serves only that file on
// its own loopback port, and the Cloudflare quick tunnel points at that
// process, never at the studio on port 3000. Everything is torn down on
// success, failure, timeout or studio shutdown.

const EXTENDED_PATH = [
  "/opt/homebrew/bin",
  "/usr/local/bin",
  "/usr/bin",
  "/bin",
].join(":");

const live = new Set<ChildProcess>();
let exitHookInstalled = false;

function track(child: ChildProcess) {
  live.add(child);
  child.once("exit", () => live.delete(child));
  if (!exitHookInstalled) {
    exitHookInstalled = true;
    const killAll = () => {
      for (const c of live) {
        try {
          c.kill("SIGTERM");
        } catch {}
      }
    };
    // Signals are left to Next.js; the share server also exits on its own
    // when its parent changes, so an orphaned tunnel only reaches a dead port.
    process.once("exit", killAll);
  }
}

function kill(child: ChildProcess | undefined) {
  if (!child || child.exitCode !== null) return;
  try {
    child.kill("SIGTERM");
  } catch {}
  setTimeout(() => {
    if (child.exitCode === null) {
      try {
        child.kill("SIGKILL");
      } catch {}
    }
  }, 3000).unref();
}

function findCloudflared(): string {
  for (const c of ["/opt/homebrew/bin/cloudflared", "/usr/local/bin/cloudflared"]) {
    if (fs.existsSync(c)) return c;
  }
  return "cloudflared";
}

const NOT_INSTALLED =
  'cloudflared is not installed. Run "brew install cloudflared" once to publish local MP4s to Instagram.';

function startShareServer(
  filePath: string,
  token: string,
  ttlMs: number
): Promise<{ child: ChildProcess; port: number; urlPath: string }> {
  const script = path.join(process.cwd(), "scripts", "media-share-server.mjs");
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script], {
      // Minimal environment: no API keys or studio secrets reach this process.
      env: { PATH: EXTENDED_PATH, NODE_ENV: "production" } as NodeJS.ProcessEnv,
      stdio: ["pipe", "pipe", "pipe"],
    });
    track(child);
    let settled = false;
    const fail = (msg: string) => {
      if (settled) return;
      settled = true;
      kill(child);
      reject(new Error(msg));
    };
    const timer = setTimeout(() => fail("Media share server did not start."), 10_000);
    let out = "";
    child.stdout?.on("data", (b: Buffer) => {
      out += b.toString("utf-8");
      const line = out.split("\n")[0];
      if (!settled && out.includes("\n")) {
        try {
          const info = JSON.parse(line) as { port: number; path: string };
          settled = true;
          clearTimeout(timer);
          resolve({ child, port: info.port, urlPath: info.path });
        } catch {
          fail("Media share server sent an invalid start message.");
        }
      }
    });
    let err = "";
    child.stderr?.on("data", (b: Buffer) => {
      err = (err + b.toString("utf-8")).slice(-500);
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      fail(`Media share server exited (code ${code ?? "?"}): ${err.trim().split("\n").pop() ?? ""}`);
    });
    child.stdin?.end(JSON.stringify({ filePath, token, ttlMs }));
  });
}

function startTunnel(port: number): Promise<{ child: ChildProcess; url: string }> {
  return new Promise((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawn(
        findCloudflared(),
        ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${port}`],
        { env: { PATH: EXTENDED_PATH, HOME: process.env.HOME ?? "", NODE_ENV: "production" } as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] }
      );
    } catch {
      reject(new Error(NOT_INSTALLED));
      return;
    }
    track(child);
    let settled = false;
    const fail = (msg: string) => {
      if (settled) return;
      settled = true;
      kill(child);
      reject(new Error(msg));
    };
    const timer = setTimeout(() => fail("Timed out starting the temporary Cloudflare tunnel."), 25_000);
    const onChunk = (buf: Buffer) => {
      const m = buf.toString("utf-8").match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (m && !settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ child, url: m[0] });
      }
    };
    child.stdout?.on("data", onChunk);
    child.stderr?.on("data", onChunk);
    child.on("error", () => {
      clearTimeout(timer);
      fail(NOT_INSTALLED);
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      fail(`Temporary Cloudflare tunnel exited early (code ${code ?? "?"}).`);
    });
  });
}

export interface MediaShare {
  publicUrl: string;
  localUrl: string;
  close: () => void;
}

/**
 * Share `realFilePath` (already validated with resolveSafeFile) at an
 * unguessable public URL. Always call close() in a finally block; the share
 * also expires on its own after `ttlMs`.
 */
export async function shareFilePublicly(realFilePath: string, ttlMs = 10 * 60_000): Promise<MediaShare> {
  const token = crypto.randomBytes(32).toString("hex");
  const server = await startShareServer(realFilePath, token, ttlMs);
  let tunnel: { child: ChildProcess; url: string } | undefined;
  try {
    tunnel = await startTunnel(server.port);
  } catch (err) {
    kill(server.child);
    throw err;
  }
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    kill(tunnel?.child);
    kill(server.child);
  };
  const hardStop = setTimeout(close, ttlMs + 5_000);
  hardStop.unref();
  return {
    publicUrl: `${tunnel.url}${server.urlPath}`,
    localUrl: `http://127.0.0.1:${server.port}${server.urlPath}`,
    close: () => {
      clearTimeout(hardStop);
      close();
    },
  };
}

/** Test hook: start only the local share server (no tunnel). */
export async function startLocalShareForTest(realFilePath: string, ttlMs = 60_000) {
  const token = crypto.randomBytes(32).toString("hex");
  const s = await startShareServer(realFilePath, token, ttlMs);
  return { port: s.port, urlPath: s.urlPath, token, close: () => kill(s.child) };
}
