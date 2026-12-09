import crypto from "node:crypto";

interface TempMediaEntry {
  filePath: string;
  expiresAt: number;
}

const g = globalThis as typeof globalThis & {
  __studioTempMedia?: Map<string, TempMediaEntry>;
};

if (!g.__studioTempMedia) {
  g.__studioTempMedia = new Map<string, TempMediaEntry>();
}

export function registerTempVideo(
  filePath: string,
  ttlMs = 10 * 60 * 1000
): string {
  const token = crypto.randomBytes(24).toString("hex");
  g.__studioTempMedia!.set(token, {
    filePath,
    expiresAt: Date.now() + ttlMs,
  });
  return token;
}

export function getTempVideoPath(token: string): string | null {
  const entry = g.__studioTempMedia!.get(token);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    g.__studioTempMedia!.delete(token);
    return null;
  }
  return entry.filePath;
}

export function revokeTempVideo(token: string): void {
  g.__studioTempMedia!.delete(token);
}
