import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { sandbox } from "../helpers";

const ffmpeg = (() => {
  try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); return true; } catch { return false; }
})();
/** Set to a filmcraft-cli binary to check the export with FilmCraft's own importer. */
const filmcraft = process.env.FILMCRAFT_CLI;

describe.skipIf(!ffmpeg)("handing a cut to Bang On Pro", () => {
  let root: string;
  let store: typeof import("@/lib/store");
  let brief: typeof import("@/app/api/video/editing-brief/route");
  let exporter: typeof import("@/app/api/video/export-project/route");
  let cardId: string;
  let clip: string;
  const call = async (route: { POST: (r: NextRequest) => Promise<Response> }, body: object) => {
    const res = await route.POST(new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify(body) }));
    return { status: res.status, body: await res.json() };
  };

  beforeAll(async () => {
    ({ root } = sandbox());
    store = await import("@/lib/store");
    brief = await import("@/app/api/video/editing-brief/route");
    exporter = await import("@/app/api/video/export-project/route");
    const workDir = path.join(root, "cutter");
    const work = path.join(workDir, "work");
    fs.mkdirSync(work, { recursive: true });
    clip = path.join(root, "talking & head.mp4");
    const graphics = path.join(work, "graphics.mov");
    const music = path.join(work, "music.wav");
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc=size=640x360:rate=30:duration=6",
      "-f", "lavfi", "-i", "sine=frequency=440:duration=6", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", clip]);
    execFileSync("ffmpeg", ["-v", "error", "-i", clip, "-t", "4", "-vf", "crop=202:360", "-c:a", "copy", path.join(workDir, "final.mp4")]);
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=blue:size=320x180:rate=30:duration=1,format=rgba",
      "-c:v", "prores_ks", "-profile:v", "4444", "-pix_fmt", "yuva444p10le", graphics]);
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=220:duration=5", music]);
    fs.writeFileSync(path.join(work, "export_title.txt"), "Clinic teardown\n");
    fs.writeFileSync(path.join(work, "edit_manifest.json"), JSON.stringify({
      rawVideoPath: clip, segments: [[1, 3], [4, 6]],
      overlays: [{ path: graphics, label: "Title card", startSec: 1, durationSec: 1 }],
      music: [{ path: music, startSec: 0, durationSec: 4, gainDb: -12, fadeIn: 0.5, fadeOut: 1 }],
    }));
    const card = store.addCard({ title: "Clinic teardown", stage: "editing" } as never);
    cardId = card.id;
    const at = "2026-12-01T10:00:00.000Z";
    store.updateDb((db) => {
      db.cards.find((c) => c.id === cardId)!.strategyBrief = { text: "Show the tedium before the fix.", createdAt: at };
      db.videoJobs = [{
        id: "job-1", cardId, title: "Clinic", prompt: "Cut this into a tight teardown", footagePaths: [clip],
        status: "completed", version: 3, outputVersion: 3, workDir, logs: [], summary: "Removed two pauses.",
        outputVideoPath: path.join(workDir, "final.mp4"), createdAt: at, updatedAt: at,
        revisions: [{ version: 2, request: "Remove the pause at 0:01 & tighten <this>", at }, { version: 3, request: "Lower the music", at }],
      } as never];
      db.memories = [
        { id: "white", text: "From now on, white captions in sentence case", scope: "global", kind: "preference", updatedAt: at },
        { id: "stale", text: "Captions should be big and yellow", scope: "global", kind: "preference", updatedAt: "2026-09-01T10:00:00.000Z" },
        { id: "old", text: "Yellow captions", replacedBy: "white", updatedAt: at },
        { id: "fee", text: "The £900 sponsor wants the logo in the intro", scope: "project", cardId, updatedAt: at },
        { id: "other", text: "Captions for the other client", scope: "project", cardId: "elsewhere", updatedAt: at },
        { id: "life", text: "I live in Leeds", scope: "global", updatedAt: at },
      ];
      db.messages.push({ id: "said", sender: "user", cardId, content: "Let's keep the ending on the empty clipboard shot.", createdAt: at });
      return true;
    });
  });

  it("keeps whole frame rates whole", async () => {
    const { resolveFrameRateSpec } = await import("@/lib/project-export");
    expect([24, 25, 30, 60].map((f) => [resolveFrameRateSpec(f).timebase, resolveFrameRateSpec(f).ntsc]))
      .toEqual([[24, false], [25, false], [30, false], [60, false]]);
    expect([23.976, 29.97, 29.98, 59.94].map((f) => resolveFrameRateSpec(f).ntsc)).toEqual([true, true, true, true]);
  });

  it("shows what would be sent, scoped to this project, and exports nothing until it is approved", async () => {
    const { status, body } = await call(brief, { action: "draft", jobId: "job-1", cardId });
    expect(status).toBe(200);
    expect(body.content.preferences.map((p: { id: string }) => p.id).sort()).toEqual(["fee", "stale", "white"]);
    expect(body.untick.sort()).toEqual(["fee", "stale"]);
    expect(body.content.decisions.map((d: { id: string }) => d.id)).toEqual(["said"]);
    expect(body.content.revisions.map((r: { version: number }) => r.version)).toEqual([1, 2, 3]);
    const { timeline, limits } = body.content;
    expect(timeline).toMatchObject({ basis: "cutter", fps: 30, durationSec: 4 });
    expect(timeline.clips.map((c: { sourceIn: number; timelineIn: number }) => [c.sourceIn, c.timelineIn])).toEqual([[1, 0], [4, 2]]);
    expect(timeline.removed.map((r: { sourceIn: number; sourceOut: number }) => [r.sourceIn, r.sourceOut])).toEqual([[0, 1], [3, 4]]);
    expect(limits.join()).toContain("reframed");
    expect(store.readDb().editingBriefs ?? []).toEqual([]);
    expect((await call(exporter, { format: "filmcraft", jobId: "job-1", cardId })).status).toBe(409);
    expect((await call(brief, { action: "draft", jobId: "job-1", cardId: "elsewhere" })).status).toBe(404);
  });

  const approve = async () => {
    const draft = (await call(brief, { action: "draft", jobId: "job-1", cardId })).body;
    return call(brief, { action: "approve", jobId: "job-1", cardId, draftHash: draft.draftHash, include: ["white", "said"], note: "Match the colour." });
  };

  it("exports exactly what was approved, and refuses it once the cut or the brief changes", async () => {
    expect((await call(brief, { action: "approve", jobId: "job-1", cardId, draftHash: "stale", include: [] })).status).toBe(409);
    const approved = (await approve()).body.brief;
    expect(approved).toMatchObject({ schema: "nextdraft.editing-brief", version: 1, cut: { version: 3 } });
    const { status, body } = await call(exporter, { format: "filmcraft", jobId: "job-1", cardId, briefId: approved.id });
    expect(status).toBe(200);
    const dir = path.dirname(body.filePath);
    expect(JSON.parse(fs.readFileSync(path.join(dir, "editing-brief.json"), "utf8"))).toEqual(approved);
    const all = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("\n");
    expect(all).not.toMatch(/£900|other client|Leeds|yellow/i);
    expect(fs.readFileSync(path.join(dir, "editing-brief.md"), "utf8")).toContain("white captions");

    // The first Bang On Pro still gets its own project, with the brief beside it.
    const legacy = await call(exporter, { format: "bangon", jobId: "job-1", cardId, briefId: approved.id });
    const project = JSON.parse(fs.readFileSync(legacy.body.filePath, "utf8"));
    expect(project.version).toBe(2);
    expect(JSON.stringify(project)).not.toContain("editing-brief");
    expect(fs.existsSync(path.join(path.dirname(legacy.body.filePath), "editing-brief.json"))).toBe(true);

    store.updateDb((db) => { db.editingBriefs![0].preferences[0].text = "Changed later"; return true; });
    expect((await call(exporter, { format: "filmcraft", jobId: "job-1", cardId, briefId: approved.id })).status).toBe(409);
    const again = (await approve()).body.brief;
    store.updateDb((db) => { db.videoJobs[0].version = 4; db.videoJobs[0].outputVersion = 4; return true; });
    expect((await call(exporter, { format: "filmcraft", jobId: "job-1", cardId, briefId: again.id })).status).toBe(409);
  });

  it.skipIf(!filmcraft)("opens in FilmCraft with the cuts, music level and notes in place", async () => {
    const approved = (await approve()).body.brief;
    const { body } = await call(exporter, { format: "filmcraft", jobId: "job-1", cardId, briefId: approved.id });
    const out = path.join(root, "imported.fcproj");
    const run = (...args: string[]) => execFileSync(filmcraft!, ["--data-dir", path.join(root, "fc"), ...args], { encoding: "utf8" });
    run("--save-as", out, "import", body.filePath);
    const inspected = run("--project", out, "inspect", "sequence");
    const sequence = JSON.parse(inspected);
    const project = fs.readFileSync(out, "utf8");
    const tick = 254_016_000_000;
    if (process.env.HANDOFF_OUT) {
      fs.cpSync(path.dirname(body.filePath), process.env.HANDOFF_OUT, { recursive: true });
      fs.copyFileSync(out, path.join(process.env.HANDOFF_OUT, "imported.fcproj"));
      fs.writeFileSync(path.join(process.env.HANDOFF_OUT, "inspect.txt"), inspected);
    }
    const [picture, graphics] = sequence.video.map((t: { items: Record<string, number>[] }) =>
      t.items.map((i) => [i.startFrame, i.endFrame, i.sourceIn / tick, i.sourceOut / tick]));
    expect(picture).toEqual([[0, 60, 1, 3], [60, 120, 4, 6]]);
    expect(graphics).toEqual([[30, 60, 0, 1]]);
    expect(sequence.audio[1].items[0]).toMatchObject({ name: "music.wav", startFrame: 0, endFrame: 120 });
    const fades = [...project.matchAll(/"time":(\d+),"value":\{"Float":(-?[\d.]+)\}/g)].map((m) => [Number(m[1]) / tick, Math.round(Number(m[2]))]);
    expect(fades).toEqual([[0, -287], [0.5, -12], [3, -12], [4, -287]]);
    expect(sequence.markers.map((m: { name: string; start: number }) => [m.name, m.start / tick])).toEqual([
      ["Editing brief", 0], ["v3 request", 0], ["v2 request", 1],
    ]);
    expect(sequence.markers[2].comment).toContain("pause at 0:01 & tighten <this>");
    // Every file is found: an export with anything offline fails.
    run("--project", out, "export", path.join(root, "check.mp4"), "--scale", "0.25");
    expect(fs.statSync(path.join(root, "check.mp4")).size).toBeGreaterThan(1000);
  });
});
