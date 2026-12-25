import { NextRequest, NextResponse } from "next/server";
import { MAX_ATTACHMENT_BYTES } from "@/lib/attachment-types";
import { AttachmentError, documentText } from "@/lib/attachments";
import { readImport } from "@/lib/memory-import";

export const runtime = "nodejs";

const MAX_TEXT = 400_000;

/**
 * Read text or a document the user chose and return notes to review.
 * Nothing is saved, sent to a model or kept. Send { text }, or the file's bytes with ?filename=.
 */
export async function POST(req: NextRequest) {
  try {
    const filename = req.nextUrl.searchParams.get("filename");
    let text: string;
    if (filename) {
      if (filename.toLowerCase().endsWith(".json")) {
        text = Buffer.from(await req.arrayBuffer()).toString("utf8");
      } else {
        const length = Number(req.headers.get("content-length") ?? 0);
        if (length > MAX_ATTACHMENT_BYTES) throw new AttachmentError("That file is larger than 25 MB.", 413);
        ({ text } = await documentText(filename, Buffer.from(await req.arrayBuffer())));
      }
    } else {
      const body = await req.json().catch(() => ({}));
      text = typeof body.text === "string" ? body.text : "";
    }
    if (!text.trim()) throw new AttachmentError("There is no text to read.");
    if (text.length > MAX_TEXT) throw new AttachmentError("That's too long to review as notes. Ask the other app for a summary and import that.", 413);
    return NextResponse.json(readImport(text));
  } catch (err) {
    return err instanceof AttachmentError
      ? NextResponse.json({ error: err.message }, { status: err.status })
      : NextResponse.json({ error: "Could not read that file." }, { status: 500 });
  }
}
