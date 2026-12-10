import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { sandbox } from "../helpers";

// Produces a real Bang On Pro project from a generated clip. When
// BOE_INTEROP_OUT is set, the project folder path is written there so the
// Bang On Pro test suite can load it with its own decoder.
function hasFfmpeg(): boolean {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe.skipIf(!hasFfmpeg())("Bang On Pro project export", () => {
  it("writes a version-2 project.json with media, clips and an analysis cache", async () => {
    const { root } = sandbox();
    const clip = path.join(root, "talking-head.mp4");
    execFileSync("ffmpeg", [
      "-v", "error", "-f", "lavfi", "-i", "testsrc=size=640x360:rate=30:duration=3",
      "-f", "lavfi", "-i", "sine=frequency=440:duration=3",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", clip,
    ]);
    const { exportVideoProject } = await import("@/lib/project-export");
    const res = await exportVideoProject({ format: "bangon", title: "Interop Check", primaryVideoPath: clip });
    const project = JSON.parse(fs.readFileSync(res.filePath, "utf-8"));
    expect(project.version).toBe(2);
    expect(project.media.length).toBeGreaterThan(0);
    expect(project.clips.length).toBeGreaterThan(0);
    expect(fs.realpathSync(project.media[0].path)).toBe(fs.realpathSync(clip));
    if (process.env.BOE_INTEROP_OUT) fs.writeFileSync(process.env.BOE_INTEROP_OUT, String(res.projectDir));
  }, 120_000);
});
