import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// Local session secret. Anyone who can call the studio API can read every
// connected account, so requests must prove they came from the owner's
// browser or the Nextdraft.app wrapper, not just from this machine.
//
// The token lives in data/.session-token (mode 0600, git-ignored). The Mac
// wrapper and `npm run dev` hand it to the browser once via ?nd_token=...,
// and the middleware swaps it for an HttpOnly cookie.

export const SESSION_COOKIE = "nd_session";
export const SESSION_QUERY_PARAM = "nd_token";
export const SESSION_HEADER = "x-nextdraft-token";

const TOKEN_RE = /^[a-f0-9]{64}$/;

export function sessionTokenPath(root = process.cwd()): string {
  return path.join(root, "data", ".session-token");
}

let cached: { token: string; mtimeMs: number } | null = null;

export function getOrCreateSessionToken(root = process.cwd()): string {
  const file = sessionTokenPath(root);
  try {
    const stat = fs.statSync(file);
    if (cached && cached.mtimeMs === stat.mtimeMs) return cached.token;
    const token = fs.readFileSync(file, "utf-8").trim();
    if (TOKEN_RE.test(token)) {
      if ((stat.mode & 0o077) !== 0) fs.chmodSync(file, 0o600);
      cached = { token, mtimeMs: stat.mtimeMs };
      return token;
    }
  } catch {
    // Missing or unreadable: create below.
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const token = crypto.randomBytes(32).toString("hex");
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, token, { mode: 0o600, flag: "wx" });
  fs.renameSync(tmp, file);
  cached = { token, mtimeMs: fs.statSync(file).mtimeMs };
  return token;
}

export function tokensMatch(candidate: string | null | undefined, expected: string): boolean {
  if (!candidate || !TOKEN_RE.test(candidate)) return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function makeWrapperProof(token: string, challenge: string | null): string | null {
  if (!challenge || !/^[a-f0-9]{32}$/.test(challenge)) return null;
  return crypto.createHmac("sha256", token).update(`nextdraft-wrapper-probe:${challenge}`).digest("hex");
}
