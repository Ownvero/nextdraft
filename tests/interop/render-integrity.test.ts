import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verifyRenderedVideo } from "@/lib/render-integrity";

const ffmpeg = (args: string[]) => execFileSync("ffmpeg", ["-v", "error", ...args]);
let workDir: string;
let valid: string;

beforeAll(() => {
  workDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "nextdraft-render-integrity-")));
  valid = path.join(workDir, "final.mp4");
  ffmpeg(["-f", "lavfi", "-i", "testsrc2=size=96x64:rate=10:duration=3", "-c:v", "libx264", "-movflags", "+faststart", valid]);
});

afterAll(() => {
  if (workDir) fs.rmSync(workDir, { recursive: true, force: true });
});

describe("render integrity", () => {
  it("accepts a real MP4 independently of its size", async () => {
    await expect(verifyRenderedVideo(valid, workDir, process.env)).resolves.toBe(3);
    await expect(verifyRenderedVideo(valid, workDir, process.env, undefined, undefined, "4k"))
      .rejects.toThrow("Expected 3840 × 2160");
  });

  it("rejects corrupt and audio-only output", async () => {
    const junk = path.join(workDir, "junk.mp4");
    const audio = path.join(workDir, "audio.mp4");
    fs.writeFileSync(junk, Buffer.alloc(11_000));
    ffmpeg(["-f", "lavfi", "-i", "sine=duration=1", "-c:a", "aac", audio]);
    await expect(verifyRenderedVideo(junk, workDir, process.env)).rejects.toThrow("invalid, incomplete");
    await expect(verifyRenderedVideo(audio, workDir, process.env)).rejects.toThrow("invalid, incomplete");
  });

  it("rejects a partial render whose headers still advertise a positive duration", async () => {
    const partial = path.join(workDir, "partial.mp4");
    const bytes = fs.readFileSync(valid);
    fs.writeFileSync(partial, bytes.subarray(0, Math.floor(bytes.length * 0.75)));
    const reported = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", partial]);
    expect(Number(reported.toString().trim())).toBeGreaterThan(0);
    await expect(verifyRenderedVideo(partial, workDir, process.env)).rejects.toThrow("invalid, incomplete");
  });

  it("rejects linked files in place of a newly rendered artifact", async () => {
    const symlink = path.join(workDir, "symlink.mp4");
    const hardlink = path.join(workDir, "hardlink.mp4");
    fs.symlinkSync(valid, symlink);
    fs.linkSync(valid, hardlink);
    await expect(verifyRenderedVideo(symlink, workDir, process.env)).rejects.toThrow("standalone video file");
    await expect(verifyRenderedVideo(hardlink, workDir, process.env)).rejects.toThrow("standalone video file");
  });

  it("rejects an unchanged copy of the previously published render", async () => {
    const copy = path.join(workDir, "revision.mp4");
    fs.copyFileSync(valid, copy);
    await expect(verifyRenderedVideo(copy, workDir, process.env, undefined, valid))
      .rejects.toThrow("unchanged copy of the previous render");
  });
});
