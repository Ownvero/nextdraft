import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  appDataDir,
  childEnv,
  envValue,
  findExecutable,
  parseWindowsShim,
  toolSearchDirs,
} from "../../src/lib/platform";
import { isExternalDrive } from "../../src/lib/safe-paths";
import { buildAssSubtitles } from "../../src/lib/video-engine";

describe("appDataDir", () => {
  it("uses each OS's per-user app data folder", () => {
    expect(appDataDir("Nextdraft", "darwin", {}, "/Users/a")).toBe("/Users/a/Library/Application Support/Nextdraft");
    expect(appDataDir("Nextdraft", "win32", { APPDATA: "C:\\Users\\a\\AppData\\Roaming" }, "C:\\Users\\a"))
      .toBe("C:\\Users\\a\\AppData\\Roaming\\Nextdraft");
    expect(appDataDir("Nextdraft", "win32", {}, "C:\\Users\\a")).toBe("C:\\Users\\a\\AppData\\Roaming\\Nextdraft");
    expect(appDataDir("Nextdraft", "linux", {}, "/home/a")).toBe("/home/a/.local/share/Nextdraft");
    expect(appDataDir("Nextdraft", "linux", { XDG_DATA_HOME: "/data" }, "/home/a")).toBe("/data/Nextdraft");
    expect(appDataDir("Nextdraft", "linux", { XDG_DATA_HOME: "relative" }, "/home/a")).toBe("/home/a/.local/share/Nextdraft");
  });
});

describe("toolSearchDirs", () => {
  it("adds Windows install locations and reads Path case-insensitively", () => {
    const dirs = toolSearchDirs("win32", {
      Path: "C:\\Windows\\system32;c:\\users\\a\\appdata\\roaming\\npm;relative",
      APPDATA: "C:\\Users\\a\\AppData\\Roaming",
      LOCALAPPDATA: "C:\\Users\\a\\AppData\\Local",
    }, "C:\\Users\\a");
    expect(dirs).toContain("C:\\Users\\a\\AppData\\Roaming\\npm");
    expect(dirs).toContain("C:\\Users\\a\\AppData\\Local\\Microsoft\\WinGet\\Links");
    expect(dirs).toContain("C:\\Windows\\system32");
    expect(dirs).not.toContain("relative");
    // Deduplicated case-insensitively.
    expect(dirs.filter((d) => d.toLowerCase() === "c:\\users\\a\\appdata\\roaming\\npm")).toHaveLength(1);
    expect(dirs.some((d) => d.startsWith("/opt/homebrew"))).toBe(false);
  });

  it("covers Homebrew on both Apple silicon and Intel Macs", () => {
    const dirs = toolSearchDirs("darwin", { PATH: "/usr/bin" }, "/Users/a");
    expect(dirs).toEqual(expect.arrayContaining(["/opt/homebrew/bin", "/usr/local/bin", "/Users/a/.local/bin", "/usr/bin"]));
  });

  it("covers common Linux locations", () => {
    const dirs = toolSearchDirs("linux", { PATH: "" }, "/home/a");
    expect(dirs).toEqual(expect.arrayContaining(["/usr/local/bin", "/usr/bin", "/snap/bin", "/home/a/.local/bin"]));
  });
});

describe("childEnv", () => {
  it("sets PATH under exactly one key and leaks no server secrets", () => {
    process.env.NEXTDRAFT_TEST_SECRET = "should-not-leak";
    const env = childEnv({ TMPDIR: "/tmp/x" });
    expect(Object.keys(env).filter((k) => k.toUpperCase() === "PATH")).toEqual(["PATH"]);
    expect(env.NEXTDRAFT_TEST_SECRET).toBeUndefined();
    expect(env.TMPDIR).toBe("/tmp/x");
    expect(env.HOME).toBeTruthy();
    const inherited = childEnv({}, { inherit: true });
    expect(Object.keys(inherited).filter((k) => k.toUpperCase() === "PATH")).toEqual(["PATH"]);
    delete process.env.NEXTDRAFT_TEST_SECRET;
  });

  it("reads variables case-insensitively", () => {
    expect(envValue({ Path: "x" }, "PATH")).toBe("x");
  });
});

describe("findExecutable", () => {
  it.runIf(process.platform === "win32")("honours PATHEXT on Windows", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nd-bin-"));
    fs.writeFileSync(path.join(dir, "claude.cmd"), "@echo off\r\n");
    const found = findExecutable("claude", [dir], "win32", { PATHEXT: ".COM;.EXE;.BAT;.CMD" });
    // Windows paths are case-insensitive; PATHEXT supplies ".CMD".
    expect(found?.toLowerCase()).toBe(path.win32.join(dir, "claude.cmd").toLowerCase());
    expect(findExecutable("missing", [dir], "win32", {})).toBeNull();
  });

  it.skipIf(process.platform === "win32")("requires the execute bit on macOS and Linux", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nd-bin-"));
    fs.writeFileSync(path.join(dir, "tool"), "#!/bin/sh\n", { mode: 0o644 });
    expect(findExecutable("tool", [dir], process.platform)).toBeNull();
    fs.chmodSync(path.join(dir, "tool"), 0o755);
    expect(findExecutable("tool", [dir], process.platform)).toBe(path.join(dir, "tool"));
  });
});

describe("parseWindowsShim", () => {
  const npmShim = (target: string) => [
    "@ECHO off",
    "GOTO start",
    ":find_dp0",
    "SET dp0=%~dp0",
    "EXIT /b",
    ":start",
    "SETLOCAL",
    "CALL :find_dp0",
    'IF EXIST "%dp0%\\node.exe" (',
    '  SET "_prog=%dp0%\\node.exe"',
    ") ELSE (",
    '  SET "_prog=node"',
    ")",
    `endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\${target}" %*`,
  ].join("\r\n");

  it("runs an npm JS shim's entry point with Node instead of cmd.exe", () => {
    const parsed = parseWindowsShim(
      "C:\\Users\\a\\AppData\\Roaming\\npm\\claude.cmd",
      npmShim("node_modules\\@anthropic-ai\\claude-code\\cli.js"),
    );
    expect(parsed).toEqual({
      command: process.execPath,
      args: ["C:\\Users\\a\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\cli.js"],
    });
  });

  it("runs a native .exe directly", () => {
    const parsed = parseWindowsShim(
      "C:\\npm\\codex.cmd",
      '@ECHO off\r\n"%~dp0\\node_modules\\@openai\\codex\\bin\\codex.exe"   %*\r\n',
    );
    expect(parsed).toEqual({ command: "C:\\npm\\node_modules\\@openai\\codex\\bin\\codex.exe", args: [] });
  });

  it("refuses shims it can't understand", () => {
    expect(parseWindowsShim("C:\\x\\tool.cmd", "@echo off\r\ncall something %*\r\n")).toBeNull();
  });
});

describe("isExternalDrive", () => {
  it("recognises external drives per OS", () => {
    expect(isExternalDrive("/Volumes/Footage/clips", "/Users/a", "darwin")).toBe(true);
    expect(isExternalDrive("/media/a/Footage", "/home/a", "linux")).toBe(true);
    expect(isExternalDrive("/run/media/a/Footage", "/home/a", "linux")).toBe(true);
    expect(isExternalDrive("/etc", "/home/a", "linux")).toBe(false);
    expect(isExternalDrive("D:\\Footage", "C:\\Users\\a", "win32")).toBe(true);
    expect(isExternalDrive("C:\\Windows", "C:\\Users\\a", "win32")).toBe(false);
    expect(isExternalDrive("\\\\server\\share\\x", "C:\\Users\\a", "win32")).toBe(false);
  });
});

describe("buildAssSubtitles", () => {
  const cues = [{ start: 1.5, end: 3.25, text: "hi {\\b1}there\nfriend" }];

  it("matches the caption styles and strips ASS override tags", () => {
    const yellow = buildAssSubtitles(cues, 1080, 1920, "bold-yellow");
    expect(yellow).toContain("PlayResX: 1080");
    expect(yellow).toContain(",&H001FDEFF,");
    expect(yellow).toContain("Dialogue: 0,0:00:01.50,0:00:03.25,Caption,,0,0,0,,HI B1THERE\\NFRIEND");
    expect(yellow).not.toMatch(/\{\\b1\}/);
    expect(buildAssSubtitles(cues, 1920, 1080, "creator-indigo")).toContain(",&H14F26663,");
  });

  function ffmpegHasLibass(): boolean {
    try {
      return /\bsubtitles\b/.test(execFileSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }));
    } catch {
      return false;
    }
  }

  it.skipIf(!ffmpegHasLibass())("burns with FFmpeg's libass", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nd-ass-"));
    fs.writeFileSync(path.join(dir, "captions.ass"), buildAssSubtitles(cues, 320, 240, "clean-white"));
    execFileSync("ffmpeg", [
      "-y", "-f", "lavfi", "-i", "color=c=blue:s=320x240:d=4",
      "-vf", "subtitles=filename=captions.ass", "-pix_fmt", "yuv420p", "out.mp4",
    ], { cwd: dir, stdio: "ignore" });
    expect(fs.statSync(path.join(dir, "out.mp4")).size).toBeGreaterThan(1000);
  });
});

describe.runIf(process.platform === "win32")("Windows npm shims", () => {
  it("runs a .cmd shim without cmd.exe, so prompt text is never a command", async () => {
    const { execTool } = await import("../../src/lib/platform");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nd-shim-"));
    fs.mkdirSync(path.join(dir, "node_modules", "fake-cli"), { recursive: true });
    const marker = path.join(dir, "pwned.txt");
    fs.writeFileSync(
      path.join(dir, "node_modules", "fake-cli", "cli.js"),
      "process.stdout.write(JSON.stringify(process.argv.slice(2)));\n",
    );
    fs.writeFileSync(path.join(dir, "fake-cli.cmd"), [
      "@ECHO off",
      "SETLOCAL",
      "CALL :find_dp0",
      'IF EXIST "%dp0%\\node.exe" ( SET "_prog=%dp0%\\node.exe" ) ELSE ( SET "_prog=node" )',
      'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\fake-cli\\cli.js" %*',
      ":find_dp0",
      "SET dp0=%~dp0",
      "EXIT /b",
    ].join("\r\n"));
    const hostile = `hi" & echo pwned > "${marker}" & rem %PATH% | ^`;
    const { stdout } = await execTool(path.join(dir, "fake-cli.cmd"), ["-p", hostile]);
    expect(JSON.parse(stdout)).toEqual(["-p", hostile]);
    expect(fs.existsSync(marker)).toBe(false);
  });
});
