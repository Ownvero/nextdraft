// Cross-platform process helpers: where tools live, what environment a child
// gets, and how to launch a command safely on macOS, Linux and Windows.
//
// Nextdraft never runs commands through a shell: prompts, transcripts and
// captions are untrusted text, and cmd.exe would interpret them. On Windows,
// npm-installed CLIs (claude, codex, agy, npm) are .cmd batch shims, which
// Node refuses to run without a shell, so resolveCommand() reads the shim
// and runs its JavaScript entry point (or native .exe) directly.
import { execFile, spawn, type ExecFileOptions, type SpawnOptions } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

type Platform = NodeJS.Platform;
type Env = Record<string, string | undefined>;

function pathFor(platform: Platform) {
  return platform === "win32" ? path.win32 : path.posix;
}

/** Read an env var case-insensitively (Windows stores PATH as "Path"). */
export function envValue(env: Env, name: string): string | undefined {
  if (env[name] !== undefined) return env[name];
  const key = Object.keys(env).find((k) => k.toUpperCase() === name.toUpperCase());
  return key ? env[key] : undefined;
}

/** Per-user app data folder: ~/Library/Application Support, %APPDATA% or $XDG_DATA_HOME. */
export function appDataDir(
  name = "Nextdraft",
  platform: Platform = process.platform,
  env: Env = process.env,
  home = os.homedir(),
): string {
  const p = pathFor(platform);
  if (platform === "darwin") return p.join(home, "Library", "Application Support", name);
  if (platform === "win32") return p.join(envValue(env, "APPDATA") || p.join(home, "AppData", "Roaming"), name);
  const xdg = envValue(env, "XDG_DATA_HOME");
  return p.join(xdg && p.isAbsolute(xdg) ? xdg : p.join(home, ".local", "share"), name);
}

/** Folders to search for CLIs and media tools, then the inherited PATH. */
export function toolSearchDirs(
  platform: Platform = process.platform,
  env: Env = process.env,
  home = os.homedir(),
): string[] {
  const p = pathFor(platform);
  const dirs: string[] = [p.join(home, ".local", "bin"), p.join(home, ".npm-global", "bin")];
  if (platform === "darwin") {
    dirs.push("/opt/homebrew/bin", "/usr/local/bin");
  } else if (platform === "win32") {
    const appData = envValue(env, "APPDATA");
    const localAppData = envValue(env, "LOCALAPPDATA");
    const programData = envValue(env, "ProgramData");
    if (appData) dirs.push(p.join(appData, "npm"));
    if (localAppData) {
      dirs.push(p.join(localAppData, "Microsoft", "WinGet", "Links"));
      dirs.push(p.join(localAppData, "Programs", "Python", "Launcher"));
    }
    dirs.push(p.join(home, "scoop", "shims"));
    if (programData) dirs.push(p.join(programData, "chocolatey", "bin"));
  } else {
    dirs.push("/usr/local/bin", "/usr/bin", "/bin", "/snap/bin", "/home/linuxbrew/.linuxbrew/bin");
  }
  dirs.push(...(envValue(env, "PATH") || "").split(p.delimiter));
  const seen = new Set<string>();
  return dirs.filter((dir) => {
    if (!dir || !p.isAbsolute(dir)) return false;
    const key = platform === "win32" ? dir.toLowerCase() : dir;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const TOOL_DIRS = toolSearchDirs();
export const TOOL_PATH = TOOL_DIRS.join(path.delimiter);

// Variables Windows programs need to start at all (SystemRoot) or to find
// the user's profile, temp folder and installed CLIs.
const WINDOWS_BASE_VARS = [
  "SystemRoot", "SystemDrive", "windir", "ComSpec", "PATHEXT", "OS",
  "USERPROFILE", "USERNAME", "USERDOMAIN", "HOMEDRIVE", "HOMEPATH",
  "APPDATA", "LOCALAPPDATA", "ProgramData", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432",
  "CommonProgramFiles", "TEMP", "TMP", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE",
];

/**
 * Environment for a child process. By default it is minimal, so no API keys
 * or studio secrets in the server's environment reach tools. PATH is always
 * the extended tool path, set under exactly one key.
 */
export function childEnv(extra: Env = {}, opts: { inherit?: boolean } = {}): NodeJS.ProcessEnv {
  const env: Env = {};
  if (opts.inherit) {
    Object.assign(env, process.env);
  } else {
    env.HOME = process.env.HOME || os.homedir();
    env.USER = process.env.USER || envValue(process.env, "USERNAME") || "";
    env.LANG = process.env.LANG || "en_US.UTF-8";
    if (process.platform === "win32") {
      for (const name of WINDOWS_BASE_VARS) {
        const value = envValue(process.env, name);
        if (value !== undefined) env[name] = value;
      }
    }
  }
  for (const key of Object.keys(env)) if (key.toUpperCase() === "PATH") delete env[key];
  env.PATH = TOOL_PATH;
  for (const [key, value] of Object.entries(extra)) {
    if (value !== undefined) env[key] = value;
  }
  // Windows tools read TEMP/TMP, not TMPDIR.
  if (process.platform === "win32" && extra.TMPDIR) {
    env.TEMP = extra.TMPDIR;
    env.TMP = extra.TMPDIR;
  }
  return env as NodeJS.ProcessEnv;
}

function isRunnable(file: string, platform: Platform): boolean {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) return false;
    if (platform !== "win32") fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Full path of an installed command, or null. Honours PATHEXT on Windows. */
export function findExecutable(
  bin: string,
  dirs: string[] = TOOL_DIRS,
  platform: Platform = process.platform,
  env: Env = process.env,
): string | null {
  const p = pathFor(platform);
  const exts = platform === "win32"
    ? (p.extname(bin) ? [""] : (envValue(env, "PATHEXT") || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean))
    : [""];
  if (p.isAbsolute(bin)) {
    for (const ext of exts) if (isRunnable(bin + ext, platform)) return bin + ext;
    return null;
  }
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = p.join(dir, bin + ext);
      if (isRunnable(candidate, platform)) return candidate;
    }
  }
  return null;
}

export class UnsupportedLauncherError extends Error {}

/**
 * Turn an npm-style Windows batch shim into a direct command. Returns the
 * entry point the shim would run: a native .exe, or a JS file to run with Node.
 */
export function parseWindowsShim(shimPath: string, shimText: string): { command: string; args: string[] } | null {
  const dir = path.win32.dirname(shimPath);
  const targets = Array.from(
    shimText.matchAll(/"%~?dp0%?\\([^"%]+?\.(?:exe|js|cjs|mjs))"/gi),
    (m) => m[1],
  ).filter((target) => !/(^|\\)node\.exe$/i.test(target));
  const target = targets.at(-1);
  if (!target) return null;
  const full = path.win32.join(dir, target);
  if (/\.exe$/i.test(full)) return { command: full, args: [] };
  return { command: process.execPath, args: [full] };
}

function npmOnWindows(): { command: string; args: string[] } | null {
  const candidates = [
    process.env.npm_execpath,
    path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js"),
  ];
  for (const file of candidates) {
    if (file && /npm-cli\.js$/i.test(file) && fs.existsSync(file)) {
      return { command: process.execPath, args: [file] };
    }
  }
  return null;
}

/** How to launch `bin` without a shell on this machine. */
export function resolveCommand(bin: string): { command: string; args: string[] } {
  // On macOS and Linux, spawn looks `bin` up in the child's PATH (TOOL_PATH).
  if (process.platform !== "win32") return { command: bin, args: [] };
  if (bin === "npm") {
    const npm = npmOnWindows();
    if (npm) return npm;
  }
  const found = findExecutable(bin);
  if (!found) return { command: bin, args: [] }; // spawn reports ENOENT: "not installed"
  if (/\.(exe|com)$/i.test(found)) return { command: found, args: [] };
  if (/\.(cmd|bat)$/i.test(found)) {
    const parsed = parseWindowsShim(found, fs.readFileSync(found, "utf-8"));
    if (parsed && fs.existsSync(parsed.args[0] ?? parsed.command)) return parsed;
  }
  throw new UnsupportedLauncherError(
    `${bin} is installed as ${path.basename(found)}, which Nextdraft can't run without a shell. ` +
      `Reinstall ${bin} with npm or its native Windows installer.`,
  );
}

/** Python 3, avoiding the Microsoft Store stub that opens the Store instead. */
export function resolvePython(): { command: string; args: string[] } | null {
  if (process.platform !== "win32") {
    const py = findExecutable("python3");
    return py ? { command: py, args: [] } : null;
  }
  const dirs = TOOL_DIRS.filter((dir) => !/\\WindowsApps\\?$/i.test(dir));
  const launcher = findExecutable("py.exe", dirs);
  if (launcher) return { command: launcher, args: ["-3"] };
  const python = findExecutable("python.exe", dirs) ?? findExecutable("python3.exe", dirs);
  return python ? { command: python, args: [] } : null;
}

export function pythonInstallHint(): string {
  if (process.platform === "win32") return "install Python 3 from python.org (tick \"Add python.exe to PATH\")";
  if (process.platform === "darwin") return "brew install python";
  return "install python3 with your package manager";
}

type ExecResult = { stdout: string; stderr: string };

/** execFile without a shell, resolving Windows shims; stdout/stderr as UTF-8. */
export function execTool(
  bin: string,
  args: readonly string[],
  options: ExecFileOptions = {},
): Promise<ExecResult> {
  let resolved: { command: string; args: string[] };
  try {
    resolved = bin === "python3" ? (resolvePython() ?? { command: bin, args: [] }) : resolveCommand(bin);
  } catch (err) {
    return Promise.reject(err);
  }
  return promisify(execFile)(resolved.command, [...resolved.args, ...args], {
    maxBuffer: 16 * 1024 * 1024,
    ...options,
    encoding: "utf8",
    windowsHide: true,
    shell: false,
  }) as Promise<ExecResult>;
}

/** spawn without a shell, resolving Windows shims. */
export function spawnTool(bin: string, args: readonly string[], options: SpawnOptions = {}) {
  const resolved = bin === "python3" ? (resolvePython() ?? { command: bin, args: [] }) : resolveCommand(bin);
  return spawn(resolved.command, [...resolved.args, ...args], { ...options, windowsHide: true, shell: false });
}

export function installHint(tool: "ffmpeg" | "yt-dlp" | "whisper-cpp" | "cloudflared"): string {
  const win: Record<string, string> = {
    ffmpeg: "winget install Gyan.FFmpeg",
    "yt-dlp": "winget install yt-dlp.yt-dlp",
    "whisper-cpp": "download whisper-cli.exe from the whisper.cpp releases page and add it to PATH",
    cloudflared: "winget install Cloudflare.cloudflared",
  };
  const linux: Record<string, string> = {
    ffmpeg: "sudo apt install ffmpeg (or your distro's package manager)",
    "yt-dlp": "pipx install yt-dlp (or your distro's package)",
    "whisper-cpp": "build whisper.cpp or install it from your distro, and put whisper-cli on PATH",
    cloudflared: "install cloudflared from Cloudflare's Linux packages",
  };
  if (process.platform === "win32") return win[tool];
  if (process.platform === "darwin") return `brew install ${tool}`;
  return linux[tool];
}
