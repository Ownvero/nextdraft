import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { MAX_ATTACHMENT_BYTES, attachmentTypeError } from "@/lib/attachment-types";
import { AttachmentError, deleteAttachment, imagePath, saveAttachment } from "@/lib/attachments";
import { readDb } from "@/lib/store";
import { STRATEGY_THREAD } from "@/lib/threads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const IMAGE_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

function fail(err: unknown) {
  if (err instanceof AttachmentError) return NextResponse.json({ error: err.message }, { status: err.status });
  return NextResponse.json({ error: "Could not attach that file." }, { status: 500 });
}

async function readBody(req: NextRequest): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of (req.body ?? []) as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > MAX_ATTACHMENT_BYTES) throw new AttachmentError("That file is larger than 25 MB.", 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** A file chosen in the native picker. Only regular files of an allowed type are copied. */
function readPicked(raw: unknown): { name: string; bytes: Buffer } {
  if (typeof raw !== "string" || !path.isAbsolute(raw)) throw new AttachmentError("A file path is required.");
  let real: string;
  let stat: fs.Stats;
  try {
    real = fs.realpathSync(raw);
    stat = fs.statSync(real);
  } catch {
    throw new AttachmentError("File not found.", 404);
  }
  const name = path.basename(real);
  const typeError = attachmentTypeError(name);
  if (typeError) throw new AttachmentError(typeError);
  if (!stat.isFile()) throw new AttachmentError("That isn't a file.");
  if (stat.size > MAX_ATTACHMENT_BYTES) throw new AttachmentError(`"${name}" is larger than 25 MB.`, 413);
  return { name, bytes: fs.readFileSync(real) };
}

/** Attach a file: JSON { path } from the native picker, or the raw bytes of a dropped or pasted file. */
export async function POST(req: NextRequest) {
  try {
    const { searchParams } = req.nextUrl;
    const cardId = searchParams.get("cardId") || "";
    if (cardId !== STRATEGY_THREAD && !readDb().cards.some((card) => card.id === cardId)) throw new AttachmentError("Project not found", 404);
    const picked = searchParams.get("source") === "picker"
      ? readPicked(((await req.json().catch(() => ({}))) as { path?: unknown }).path)
      : { name: searchParams.get("filename") || "", bytes: await readBody(req) };
    return NextResponse.json({ file: await saveAttachment(cardId, picked.name, picked.bytes) });
  } catch (err) {
    return fail(err);
  }
}

/** Show an attached image in the chat. */
export async function GET(req: NextRequest) {
  try {
    const file = imagePath(req.nextUrl.searchParams.get("cardId") || "", req.nextUrl.searchParams.get("id") || "");
    if (!file || !fs.existsSync(file)) throw new AttachmentError("Image not found", 404);
    return new NextResponse(new Uint8Array(fs.readFileSync(file)), {
      headers: {
        "Content-Type": IMAGE_TYPES[path.extname(file)],
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (err) {
    return fail(err);
  }
}

/** Remove a file that was attached but not sent. Sent files go with their chat or project. */
export async function DELETE(req: NextRequest) {
  try {
    const cardId = req.nextUrl.searchParams.get("cardId") || "";
    const id = req.nextUrl.searchParams.get("id") || "";
    const sent = readDb().messages.some((m) => m.attachments?.files?.some((f) => f.id === id));
    if (!sent) deleteAttachment(cardId, id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return fail(err);
  }
}
