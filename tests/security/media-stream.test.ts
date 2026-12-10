import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MP4_HEADER, sandbox } from "../helpers";

const originalRoot = process.cwd();
const cutXml = "<?xml version=\"1.0\"?><xmeml version=\"5\"/>";
let base: string;
let exportPath: string;
let captionsPath: string;
let sourcePath: string;
let stream: typeof import("@/app/api/media/stream/route").GET;
let patchCard: typeof import("@/app/api/cards/route").PATCH;
let cardId: string;

beforeAll(async () => {
  const { root } = sandbox();
  base = path.dirname(root);
  const { ensureMediaDirs, EXPORTS_DIR, RENDERS_DIR } = await import("@/lib/video-engine");
  const { addCard, readDb, writeDb } = await import("@/lib/store");
  ({ GET: stream } = await import("@/app/api/media/stream/route"));
  ({ PATCH: patchCard } = await import("@/app/api/cards/route"));

  ensureMediaDirs();
  exportPath = path.join(EXPORTS_DIR, "example.xml");
  captionsPath = path.join(RENDERS_DIR, "captions.srt");
  sourcePath = path.join(base, "external-footage.mp4");
  fs.writeFileSync(exportPath, cutXml);
  fs.writeFileSync(captionsPath, "1\n00:00:00,000 --> 00:00:01,000\nCut it\n");
  fs.writeFileSync(sourcePath, MP4_HEADER);
  const card = addCard({ title: "Project", hook: "", platforms: [], stage: "ready", researchNotes: "", script: "", footagePath: sourcePath, editNotes: "" });
  cardId = card.id;
  const db = readDb();
  db.cards[0].premiereXmlPath = exportPath;
  db.cards[0].srtPath = captionsPath;
  writeDb(db);
});

afterAll(() => {
  process.chdir(originalRoot);
  if (base) fs.rmSync(base, { recursive: true, force: true });
});

function requestFile(file: string) {
  const url = new URL("http://localhost/api/media/stream");
  url.searchParams.set("path", file);
  return new NextRequest(url);
}

describe("studio media downloads", () => {
  it("serves generated exports and subtitles alongside linked original media", async () => {
    const exported = await stream(requestFile(exportPath));
    expect(exported.status).toBe(200);
    expect(await exported.text()).toBe(cutXml);
    expect((await stream(requestFile(captionsPath))).status).toBe(200);
    expect((await stream(requestFile(sourcePath))).status).toBe(200);
  });

  it("keeps external text artifacts outside the studio's download scope", async () => {
    const external = path.join(base, "external-project.xml");
    fs.writeFileSync(external, cutXml);
    expect((await stream(requestFile(external))).status).toBe(403);
  });

  it("retains the server-produced artifacts when a client updates the card", async () => {
    const request = new NextRequest("http://localhost/api/cards", {
      method: "PATCH",
      body: JSON.stringify({ id: cardId, title: "Renamed", premiereXmlPath: "", srtPath: "" }),
    });
    const response = await patchCard(request);
    expect(response.status).toBe(200);
    expect((await response.json()).card).toMatchObject({
      title: "Renamed", premiereXmlPath: exportPath, srtPath: captionsPath,
    });
  });

  it("accepts stored render captions when deriving the exported transcript", async () => {
    const { deriveSmartProjectTitle } = await import("@/lib/project-export");
    const result = await deriveSmartProjectTitle({
      primaryVideoPath: sourcePath, hasAudio: false, srtPath: captionsPath,
    });
    expect(result.transcript).toBe("Cut it");
  });
});
