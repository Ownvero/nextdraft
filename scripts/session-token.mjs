// Shared by print-signin.mjs and launch.mjs. The same logic lives in
// src/lib/session.ts: a 64-hex-char token in data/.session-token, owner-only.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export function ensureSessionToken(root = process.cwd()) {
  const file = path.join(root, "data", ".session-token");
  let token = "";
  try {
    token = fs.readFileSync(file, "utf-8").trim();
  } catch {}
  if (!/^[a-f0-9]{64}$/.test(token)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    token = crypto.randomBytes(32).toString("hex");
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, token, { mode: 0o600 });
    fs.renameSync(tmp, file);
  }
  // No-op on Windows, where the file inherits the user profile's ACL.
  fs.chmodSync(file, 0o600);
  return token;
}
