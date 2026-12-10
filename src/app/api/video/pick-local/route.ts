import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { NextRequest, NextResponse } from "next/server";

const execFileAsync = promisify(execFile);

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      mode?: "file" | "files" | "folder";
      action?: "pick" | "reveal";
      path?: string;
      promptText?: string;
    };

    if (process.platform !== "darwin") {
      return NextResponse.json(
        {
          error:
            "Native Finder picker requires macOS. Paste a local file or folder path directly instead.",
        },
        { status: 400 }
      );
    }

    // Reveal a file or folder directly in Mac Finder (great for dragging into Premiere Pro!)
    if (body.action === "reveal") {
      const target = body.path?.trim();
      if (!target || !path.isAbsolute(target) || !fs.existsSync(target)) {
        return NextResponse.json({ error: "Path not found on Mac" }, { status: 404 });
      }
      await execFileAsync("open", ["-R", target], { timeout: 10_000 });
      return NextResponse.json({ ok: true });
    }

    const mode = body.mode || "file";
    const prompt = (
      body.promptText ||
      (mode === "folder"
        ? "Select a footage folder"
        : "Select video file(s)")
    ).replace(/["\\]/g, "").slice(0, 120);

    let script = "";
    if (mode === "folder") {
      script = `
        tell application "System Events" to activate
        set chosenFolder to choose folder with prompt "${prompt}"
        return POSIX path of chosenFolder
      `;
    } else if (mode === "files") {
      script = `
        tell application "System Events" to activate
        set chosenFiles to choose file with prompt "${prompt}" of type {"public.movie", "mp4", "mov", "m4v", "mkv", "webm", "public.image", "public.audio"} with multiple selections allowed
        set outList to {}
        repeat with f in chosenFiles
          set end of outList to POSIX path of f
        end repeat
        set AppleScript's text item delimiters to linefeed
        return outList as text
      `;
    } else {
      script = `
        tell application "System Events" to activate
        set chosenFile to choose file with prompt "${prompt}" of type {"public.movie", "mp4", "mov", "m4v", "mkv", "webm"}
        return POSIX path of chosenFile
      `;
    }

    try {
      const { stdout } = await execFileAsync("osascript", ["-e", script], {
        timeout: 120_000,
      });
      const paths = stdout
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
      if (paths.length === 0) {
        return NextResponse.json({ canceled: true, paths: [] });
      }
      return NextResponse.json({
        canceled: false,
        filePath: paths[0],
        paths,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("-128") || msg.toLowerCase().includes("canceled")) {
        return NextResponse.json({ canceled: true, paths: [] });
      }
      throw err;
    }
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Could not open Finder dialog";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
