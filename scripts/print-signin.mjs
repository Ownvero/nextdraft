#!/usr/bin/env node
// Prints the one-time sign-in link for the local studio. The token is created
// with owner-only permissions (0600) if it does not exist yet; the same logic
// lives in src/lib/session.ts.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const major = Number(process.versions.node.split(".")[0]);
if (major < 20) {
  console.error(`Nextdraft needs Node.js 20 or newer (found ${process.versions.node}).`);
  process.exit(1);
}

const file = path.join(process.cwd(), "data", ".session-token");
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
fs.chmodSync(file, 0o600);
const port = process.env.PORT || "3000";
// Only show the link on an interactive terminal: when output is redirected
// (the Mac app's server log, CI, nohup) it would leave the token on disk.
if (process.stdout.isTTY || process.argv.includes("--show")) {
  console.log(`\n  Nextdraft sign-in link (keep it private):\n  http://localhost:${port}/?nd_token=${token}\n`);
} else {
  console.log("\n  Nextdraft session token ready. Run `npm run signin` in a terminal for the sign-in link.\n");
}
