import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { sandbox } from "../helpers";

it("keeps each verified local render and its Premiere export with its own attempt", async () => {
  const { root } = sandbox();
  const { renderEditedVideo } = await import("@/lib/video-engine");
  const source = path.join(root, "source.mp4");
  execFileSync("ffmpeg", [
    "-v", "error", "-f", "lavfi", "-i", "color=c=blue:s=128x72:r=24",
    "-t", "1", "-c:v", "libx264", "-pix_fmt", "yuv420p", source,
  ]);
  const original = fs.readFileSync(source);
  const options = {
    cardId: "fixture-card",
    title: "Test edit",
    inputPath: source,
    trimSilences: false,
    silenceDb: -32,
    minSilenceSec: 0.35,
    paddingSec: 0.08,
    aspectMode: "original",
    burnCaptions: false,
    captionStyle: "bold-yellow",
  } as const;

  const first = await renderEditedVideo(options);
  const previousRender = fs.readFileSync(first.renderedVideoPath);
  const next = await renderEditedVideo(options);
  expect(Math.abs(next.stats.editedDuration - 1)).toBeLessThan(1 / 24 + 0.001);
  expect(next.renderedVideoPath).not.toBe(first.renderedVideoPath);
  expect(next.premiereXmlPath).not.toBe(first.premiereXmlPath);
  expect(fs.readFileSync(first.renderedVideoPath)).toEqual(previousRender);
  expect(fs.readFileSync(source)).toEqual(original);
  expect(fs.readFileSync(first.premiereXmlPath, "utf8")).toContain("source.mp4");

  await expect(renderEditedVideo({ ...options, inputPath: path.join(root, "missing.mp4") })).rejects.toThrow();
  expect(fs.readFileSync(next.renderedVideoPath)).not.toHaveLength(0);
});
