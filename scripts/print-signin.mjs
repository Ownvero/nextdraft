#!/usr/bin/env node
// Prints the one-time sign-in link for the local studio. The token is created
// with owner-only permissions (0600) if it does not exist yet (see
// session-token.mjs).
import { ensureSessionToken } from "./session-token.mjs";

const major = Number(process.versions.node.split(".")[0]);
if (major < 20) {
  console.error(`Nextdraft needs Node.js 20 or newer (found ${process.versions.node}).`);
  process.exit(1);
}

const token = ensureSessionToken();
const port = process.env.PORT || "3000";
// Only show the link on an interactive terminal: when output is redirected
// (the Mac app's server log, CI, nohup) it would leave the token on disk.
if (process.stdout.isTTY || process.argv.includes("--show")) {
  console.log(`\n  Nextdraft sign-in link (keep it private):\n  http://localhost:${port}/?nd_token=${token}\n`);
} else {
  console.log("\n  Nextdraft session token ready. Run `npm run signin` in a terminal for the sign-in link.\n");
}
