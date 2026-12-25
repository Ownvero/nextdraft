import { NextRequest, NextResponse } from "next/server";
import { deleteProjectAttachments } from "@/lib/attachments";
import { addCard, readDb, writeDb } from "@/lib/store";
import type { ContentCard } from "@/lib/types";

export async function POST(req: NextRequest) {
  const body = (await req.json()) as Partial<ContentCard>;
  const text = typeof body.strategyBrief?.text === "string" ? body.strategyBrief.text.trim().slice(0, 6000) : "";
  const sourceMessageId = readDb().messages.find((m) => m.id === body.strategyBrief?.sourceMessageId)?.id;
  const brief = text ? { text, ...(sourceMessageId ? { sourceMessageId } : {}), createdAt: new Date().toISOString() } : undefined;
  const card = addCard({
    title: body.title?.trim() || "Untitled Video Idea",
    hook: body.hook || "",
    platforms: body.platforms?.length ? body.platforms : ["youtube", "instagram", "tiktok"],
    stage: body.stage || "idea",
    researchNotes: body.researchNotes || "",
    script: body.script || "",
    footagePath: body.footagePath || "",
    editNotes: body.editNotes || "",
    scheduledFor: body.scheduledFor,
    ...(brief ? { strategyBrief: brief } : {}),
  });
  return NextResponse.json({ card });
}

export async function PATCH(req: NextRequest) {
  const body = (await req.json()) as Partial<ContentCard> & { id: string };
  if (!body.id) {
    return NextResponse.json({ error: "Card id required" }, { status: 400 });
  }
  const db = readDb();
  const idx = db.cards.findIndex((c) => c.id === body.id);
  if (idx === -1) {
    return NextResponse.json({ error: "Card not found" }, { status: 404 });
  }
  // The render routes own these links. Keep any existing links when editing
  // a card, including if a client sends a full card back as its patch.
  const patch = { ...body };
  delete patch.uploads;
  delete patch.renderedVideoPath;
  delete patch.srtPath;
  delete patch.premiereXmlPath;
  db.cards[idx] = {
    ...db.cards[idx],
    ...patch,
    id: db.cards[idx].id,
    updatedAt: new Date().toISOString(),
  };
  writeDb(db);
  return NextResponse.json({ card: db.cards[idx] });
}

export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Card id required" }, { status: 400 });
  }
  const db = readDb();
  const existed = db.cards.some((c) => c.id === id);
  db.cards = db.cards.filter((c) => c.id !== id);
  db.summaries = db.summaries?.filter((s) => s.threadId !== id);
  writeDb(db);
  if (existed) deleteProjectAttachments(id);
  return NextResponse.json({ ok: true });
}
