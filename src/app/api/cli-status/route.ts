import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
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

async function listCodexModels(): Promise<{ value: string; label: string }[]> {
  try {
    const { stdout } = await execFileAsync("codex", ["debug", "models"], {
      cwd: tmpdir(),
      env: {
        PATH: EXTENDED_PATH,
        HOME: process.env.HOME ?? "",
        USER: process.env.USER ?? "",
        LANG: process.env.LANG ?? "en_US.UTF-8",
        TMPDIR: process.env.TMPDIR ?? tmpdir(),
        NODE_ENV: "production",
      },
      timeout: 8000,
    });
    const catalog = JSON.parse(stdout) as {
      models?: { slug?: unknown; display_name?: unknown; visibility?: unknown }[];
    };
    const models = new Map<string, string>();
    for (const model of catalog.models ?? []) {
      const { slug, display_name, visibility } = model;
      if (
        visibility === "list" &&
        typeof slug === "string" &&
        slug &&
        slug !== "default" &&
        !models.has(slug)
      ) {
        models.set(
          slug,
          typeof display_name === "string" && display_name ? display_name : slug
        );
      }
    }
    return Array.from(models, ([value, label]) => ({ value, label }));
  } catch {
    return [];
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
    codexModels: codex ? await listCodexModels() : [],
    antigravity,
    ffmpeg,
    ytDlp,
    whisper,
    python3,
    platform: process.platform,
  });
}
