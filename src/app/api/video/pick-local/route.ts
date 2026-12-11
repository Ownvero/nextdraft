import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { ATTACHMENT_EXTS } from "../../../../lib/attachment-types";
import { childEnv, execTool, findExecutable } from "../../../../lib/platform";

export const dynamic = "force-dynamic";

type PickMode = "file" | "files" | "folder" | "documents";

const VIDEO_EXTS = ["mp4", "mov", "m4v", "mkv", "webm"];
const MEDIA_EXTS = [...VIDEO_EXTS, "jpg", "jpeg", "png", "heic", "webp", "mp3", "wav", "m4a", "aac"];
const DOCUMENT_PICK_EXTS = ATTACHMENT_EXTS.map((ext) => ext.slice(1));
const PICK_TIMEOUT_MS = 5 * 60_000;

class PickerUnavailableError extends Error {}

function isCancel(err: unknown): boolean {
  const e = err as { code?: unknown; message?: string };
  // osascript reports -128 on Cancel; zenity and kdialog exit with 1.
  if (process.platform === "darwin") return /-128|User canceled/i.test(e?.message ?? "");
  return e?.code === 1;
}

function filterFor(mode: PickMode): { exts: string[]; label: string } {
  if (mode === "documents") return { exts: DOCUMENT_PICK_EXTS, label: "Images and documents" };
  return mode === "files" ? { exts: MEDIA_EXTS, label: "Media" } : { exts: VIDEO_EXTS, label: "Video" };
}

async function pickMac(mode: PickMode, prompt: string): Promise<string> {
  let script = "";
  if (mode === "folder") {
    script = `
      tell application "System Events" to activate
      set chosenFolder to choose folder with prompt "${prompt}"
      return POSIX path of chosenFolder
    `;
  } else if (mode === "files" || mode === "documents") {
    const types = mode === "documents"
      ? DOCUMENT_PICK_EXTS.map((ext) => `"${ext}"`).join(", ")
      : '"public.movie", "mp4", "mov", "m4v", "mkv", "webm", "public.image", "public.audio"';
    script = `
      tell application "System Events" to activate
      set chosenFiles to choose file with prompt "${prompt}" of type {${types}} with multiple selections allowed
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
  const { stdout } = await execTool("osascript", ["-e", script], { timeout: PICK_TIMEOUT_MS });
  return stdout;
}

async function pickWindows(mode: PickMode, prompt: string): Promise<string> {
  const { exts, label } = filterFor(mode);
  const filter = `${label}|${exts.map((e) => `*.${e}`).join(";")}|All files|*.*`;
  // Title, mode and filter arrive as environment variables so nothing the
  // browser sends is ever parsed as PowerShell.
  const script = [
    "[Console]::OutputEncoding = [Text.Encoding]::UTF8",
    "Add-Type -AssemblyName System.Windows.Forms",
    "$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false }",
    "if ($env:ND_PICK_MODE -eq 'folder') {",
    "  $d = New-Object System.Windows.Forms.FolderBrowserDialog",
    "  $d.Description = $env:ND_PICK_TITLE; $d.ShowNewFolderButton = $false",
    "  if ($d.ShowDialog($owner) -eq 'OK') { [Console]::Out.WriteLine($d.SelectedPath) }",
    "} else {",
    "  $d = New-Object System.Windows.Forms.OpenFileDialog",
    "  $d.Title = $env:ND_PICK_TITLE; $d.Filter = $env:ND_PICK_FILTER",
    "  $d.Multiselect = ($env:ND_PICK_MODE -in 'files','documents')",
    "  if ($d.ShowDialog($owner) -eq 'OK') { $d.FileNames | ForEach-Object { [Console]::Out.WriteLine($_) } }",
    "}",
    "$owner.Dispose()",
  ].join("\n");
  const { stdout } = await execTool(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-STA", "-Command", script],
    {
      timeout: PICK_TIMEOUT_MS,
      env: childEnv({ ND_PICK_MODE: mode, ND_PICK_TITLE: prompt, ND_PICK_FILTER: filter }),
    },
  );
  return stdout;
}

async function pickLinux(mode: PickMode, prompt: string): Promise<string> {
  const { exts, label } = filterFor(mode);
  const multiple = mode === "files" || mode === "documents";
  const env = childEnv(
    { DISPLAY: process.env.DISPLAY, WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY, XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS },
  );
  if (findExecutable("zenity")) {
    const args = ["--file-selection", `--title=${prompt}`];
    if (mode === "folder") args.push("--directory");
    else args.push(`--file-filter=${label} | ${exts.map((e) => `*.${e}`).join(" ")}`, "--file-filter=All files | *");
    if (multiple) args.push("--multiple", "--separator=\n");
    const { stdout } = await execTool("zenity", args, { timeout: PICK_TIMEOUT_MS, env });
    return stdout;
  }
  if (findExecutable("kdialog")) {
    const args = ["--title", prompt];
    if (mode === "folder") args.push("--getexistingdirectory", os.homedir());
    else {
      args.push("--getopenfilename", os.homedir(), `${exts.map((e) => `*.${e}`).join(" ")}|${label}`);
      if (multiple) args.push("--multiple", "--separate-output");
    }
    const { stdout } = await execTool("kdialog", args, { timeout: PICK_TIMEOUT_MS, env });
    return stdout;
  }
  throw new PickerUnavailableError(
    "No file picker found. Install zenity (GNOME) or kdialog (KDE), or paste a local file or folder path instead.",
  );
}

async function reveal(target: string) {
  if (process.platform === "darwin") {
    await execTool("open", ["-R", target], { timeout: 10_000 });
  } else if (process.platform === "win32") {
    // Explorer exits with code 1 even when it opened the window.
    await execTool("explorer.exe", [`/select,${target}`], { timeout: 10_000 }).catch(() => {});
  } else {
    const folder = fs.statSync(target).isDirectory() ? target : path.dirname(target);
    await execTool("xdg-open", [folder], { timeout: 10_000 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      mode?: PickMode;
      action?: "pick" | "reveal";
      path?: string;
      promptText?: string;
    };

    // Reveal a file or folder in Finder / Explorer / the file manager (handy for dragging into Premiere Pro).
    if (body.action === "reveal") {
      const target = body.path?.trim();
      if (!target || !path.isAbsolute(target) || !fs.existsSync(target)) {
        return NextResponse.json({ error: "Path not found on this computer" }, { status: 404 });
      }
      await reveal(target);
      return NextResponse.json({ ok: true });
    }

    const mode: PickMode = body.mode === "files" || body.mode === "folder" || body.mode === "documents" ? body.mode : "file";
    const prompt = (
      body.promptText ||
      (mode === "folder" ? "Select a footage folder" : "Select video file(s)")
    ).replace(/["\\]/g, "").slice(0, 120);

    try {
      const stdout =
        process.platform === "darwin"
          ? await pickMac(mode, prompt)
          : process.platform === "win32"
            ? await pickWindows(mode, prompt)
            : await pickLinux(mode, prompt);
      const paths = stdout
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (paths.length === 0) {
        return NextResponse.json({ canceled: true, paths: [] });
      }
      return NextResponse.json({ canceled: false, filePath: paths[0], paths });
    } catch (err) {
      if (err instanceof PickerUnavailableError) {
        return NextResponse.json({ error: err.message }, { status: 400 });
      }
      if (isCancel(err)) return NextResponse.json({ canceled: true, paths: [] });
      throw err;
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not open the file picker";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
