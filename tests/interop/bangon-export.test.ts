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
  it("writes a version-2 project with original media, placed tracks and a transcript cache", async () => {
    const { root } = sandbox();
    const clip = path.join(root, "talking-head.mp4");
    const secondCamera = path.join(root, "second camera.mp4");
    const rendered = path.join(root, "rendered.mp4");
    const workDir = path.join(root, "cutter");
    const work = path.join(workDir, "work");
    const graphics = path.join(work, "graphics.mov");
    const music = path.join(work, "music.wav");
    fs.mkdirSync(work, { recursive: true });
    execFileSync("ffmpeg", [
      "-v", "error", "-f", "lavfi", "-i", "testsrc=size=640x360:rate=30:duration=3",
      "-f", "lavfi", "-i", "sine=frequency=440:duration=3",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", clip,
    ]);
    fs.copyFileSync(clip, secondCamera);
    fs.copyFileSync(clip, rendered);
    execFileSync("ffmpeg", [
      "-v", "error", "-f", "lavfi", "-i", "color=blue:size=320x180:rate=30:duration=1,format=rgba",
      "-c:v", "prores_ks", "-profile:v", "4444", "-pix_fmt", "yuva444p10le", graphics,
    ]);
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=220:duration=2", music]);
    const unrelatedMedia = path.join(root, "other-project.mov");
    fs.copyFileSync(graphics, unrelatedMedia);
    const mediaFiles = [clip, secondCamera, rendered, graphics, music, unrelatedMedia];
    const originals = mediaFiles.map((p) => fs.readFileSync(p));
    const words = [{ text: "First", start: 0.3, end: 0.6 }, { text: "Second", start: 1.8, end: 2.1 }];
    // A cached title keeps this fixture independent of any AI provider.
    fs.writeFileSync(path.join(work, "export_title.txt"), "Interop Multitrack\n");
    fs.writeFileSync(path.join(work, "words.json"), JSON.stringify({ words }));
    const missingVideo = path.join(root, "missing.mp4");
    const missingMusic = path.join(root, "missing.wav");
    fs.writeFileSync(path.join(work, "edit_manifest.json"), JSON.stringify({
      rawVideoPath: clip,
      segments: [[0.25, 1.25], [1.75, 2.75]],
      overlays: [
        { path: graphics, label: "Fixture Graphic", startSec: 1.25, durationSec: 1 },
        { path: unrelatedMedia, label: "Another Project", startSec: 0, durationSec: 1 },
      ],
      music: [
        { path: missingMusic, startSec: 0.25, durationSec: 1 },
        { path: music, startSec: 0.5, durationSec: 2, gainDb: -12, fadeIn: 0.2, fadeOut: 0.4 },
      ],
    }));
    const { exportVideoProject } = await import("@/lib/project-export");
    const options = {
      format: "bangon" as const,
      title: "Interop Multitrack",
      primaryVideoPath: rendered,
      extraFootagePaths: [clip, secondCamera, missingVideo],
      workDir,
    };
    const res = await exportVideoProject(options);
    expect(res).toMatchObject({ cutCount: 2, hasOverlayTrack: true, hasMusicTrack: true });
    const project = JSON.parse(fs.readFileSync(res.filePath, "utf-8"));
    expect(project.version).toBe(2);
    expect(project.media.map((m: { path: string }) => m.path)).toEqual([clip, secondCamera]);
    const assetId = project.media[0].id;
    expect(project.clips).toEqual([
      expect.objectContaining({ assetId, srcIn: 0.25, srcOut: 1.25 }),
      expect.objectContaining({ assetId, srcIn: 1.75, srcOut: 2.75 }),
    ]);
    expect(project.graphics).toEqual([
      expect.objectContaining({ anchorAsset: assetId, anchorSource: 2, duration: 0.75, movie: graphics }),
    ]);
    expect(project.soundFiles).toEqual([{ path: music, duration: 2 }]);
    expect(project.sounds).toEqual([
      expect.objectContaining({ anchorAsset: assetId, anchorSource: 0.75, duration: 1.5, path: music, gainDb: -12 }),
    ]);
    const analysisPath = path.join(path.dirname(res.filePath), "cache", assetId, "analysis.json");
    const analysisBytes = fs.readFileSync(analysisPath, "utf-8");
    const analysis = JSON.parse(analysisBytes);
    expect(analysis).toMatchObject({ assetId, transcribed: true, words });
    expect(analysis.envelope.length).toBeGreaterThan(0);

    project.notes = ["Kept client notes from the first export"];
    const editedProject = JSON.stringify(project);
    fs.writeFileSync(res.filePath, editedProject);
    const next = await exportVideoProject(options);
    expect(next.projectDir).not.toBe(res.projectDir);
    expect(fs.readFileSync(res.filePath, "utf-8")).toBe(editedProject);
    expect(fs.readFileSync(analysisPath, "utf-8")).toBe(analysisBytes);
    expect(mediaFiles.map((p) => fs.readFileSync(p))).toEqual(originals);
    await expect(exportVideoProject({ ...options, primaryVideoPath: missingVideo }))
      .rejects.toMatchObject({ message: "File not found.", status: 404 });
    if (process.env.BOE_INTEROP_OUT) fs.writeFileSync(process.env.BOE_INTEROP_OUT, String(res.projectDir));
  }, 120_000);
});
