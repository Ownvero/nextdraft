import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { getOrCreateSessionToken, tokensMatch } from "./session";

// Bind the review to the selected local video, including removable drives.
// The studio session is still required on both the preview and upload routes.
export function reviewStamp(real: string) {
  const { size, dev, ino, mtimeMs, ctimeMs } = fs.statSync(real);
  return crypto
    .createHmac("sha256", getOrCreateSessionToken())
    .update(JSON.stringify(["publish-preview", real, size, dev, ino, mtimeMs, ctimeMs]))
    .digest("hex");
}
export function matchesReview(real: string, stamp: unknown) {
  return (
    path.extname(real).toLowerCase() === ".mp4" &&
    typeof stamp === "string" &&
    tokensMatch(stamp, reviewStamp(real))
  );
}
