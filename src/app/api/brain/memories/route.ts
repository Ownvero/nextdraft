import { NextResponse } from "next/server";
import { MEMORY_LIMIT, NOTE_LIMIT } from "@/lib/creator-memory";
import { makeId, updateDb } from "@/lib/store";
import { scrubSecretsFromText } from "@/lib/redact";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!body || !["save", "forget", "dismiss"].includes(body.action)) {
    return NextResponse.json({ error: "Unknown memory action." }, { status: 400 });
  }
  const { action, id, sourceId } = body;
  let error = "";
  const saved = updateDb((db) => {
    const notes = db.memories ?? [];
    const existing = notes.find((note) => note.id === id);
    if ((id !== undefined || action === "forget") && !existing) {
      error = "This memory no longer exists.";
      return;
    }
    if (existing && body.updatedAt !== existing.updatedAt) {
      error = "This memory changed. Reopen it to review the latest version.";
      return;
    }
    if (
      (sourceId !== undefined || action === "dismiss") &&
      !db.messages.some((m) => m.id === sourceId)
    ) {
      error = "Source message no longer exists.";
      return;
    }
    const others = notes.filter((note) => note.id !== id);
    if (action === "save") {
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (
        !text ||
        text.length > NOTE_LIMIT ||
        others.length >= 100 ||
        text.length + others.reduce((total, n) => total + n.text.length, 0) > MEMORY_LIMIT
      ) {
        error =
          "Keep each memory within 1,500 characters and the collection within 100 notes and 6,000 characters.";
        return;
      }
      if (scrubSecretsFromText(text, db.settings) !== text) {
        error = "Remove sensitive credentials or private links before saving.";
        return;
      }
      if (others.some((n) => n.text.toLowerCase() === text.toLowerCase())) {
        error = "This memory is already saved.";
        return;
      }
      db.memories = [
        {
          id: existing?.id ?? makeId("memory"),
          text,
          sourceId: existing?.sourceId ?? sourceId,
          updatedAt: new Date().toISOString(),
        },
        ...others,
      ];
    } else {
      if (action === "forget") db.memories = others;
      const ignore = existing?.sourceId ?? sourceId;
      if (ignore)
        db.dismissedSuggestions = [...new Set([...(db.dismissedSuggestions ?? []), ignore])].slice(-500);
    }
    return true;
  });
  return saved ? NextResponse.json({ ok: true }) : NextResponse.json({ error }, { status: 400 });
}
