import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { NextResponse } from "next/server";

const execFileAsync = promisify(execFile);

const EXTENDED_PATH = [
  process.env.HOME ? `${process.env.HOME}/.local/bin` : "",
  process.env.HOME ? `${process.env.HOME}/.npm-global/bin` : "",
  "/opt/homebrew/bin",
  "/usr/local/bin",
  process.env.PATH || "",
]
  .filter(Boolean)
  .join(":");

async function checkBinary(bin: string): Promise<boolean> {
  try {
    await execFileAsync("which", [bin], {
      env: { ...process.env, PATH: EXTENDED_PATH },
      timeout: 3000,
    });
    return true;
  } catch {
    return false;
  }
}

export const dynamic = "force-dynamic";

export async function GET() {
  const [claude, codex, antigravity, ffmpeg, ytDlp, whisper, python3] =
    await Promise.all([
      checkBinary("claude"),
      checkBinary("codex"),
      checkBinary("agy"),
      checkBinary("ffmpeg"),
      checkBinary("yt-dlp"),
      checkBinary("whisper-cli").then((ok) =>
        ok ? true : checkBinary("whisper")
      ),
      checkBinary("python3"),
    ]);
  return NextResponse.json({
    claude,
    codex,
    antigravity,
    ffmpeg,
    ytDlp,
    whisper,
    python3,
    platform: process.platform,
  });
}
