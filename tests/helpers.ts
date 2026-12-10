import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** A throwaway project root + HOME so tests never touch real user data. */
export function sandbox(): { root: string; home: string } {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "nextdraft-test-"));
  const root = path.join(base, "repo");
  const home = path.join(base, "home");
  fs.mkdirSync(path.join(root, "data"), { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  process.env.HOME = home;
  process.chdir(root);
  return { root: fs.realpathSync(root), home: fs.realpathSync(home) };
}

// Minimal valid file headers for signature checks.
export const MP4_HEADER = Buffer.concat([
  Buffer.from([0, 0, 0, 0x18]),
  Buffer.from("ftypisom"),
  Buffer.alloc(64, 1),
]);
