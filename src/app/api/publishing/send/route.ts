import { matchesReview } from "@/lib/video-review";
import { publishing, transfers } from "@/lib/upload-progress";
import { NextResponse } from "next/server";
import { uploadYouTubeVideo } from "@/lib/youtube-publish";
import { publishXVideo } from "@/lib/x-publish";
import { resolveSafeFile, UnsafePathError } from "@/lib/safe-paths";
import { readDb, updateDb } from "@/lib/store";
import { scrubCurrentSecrets } from "@/lib/server-redact";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET() {
  return NextResponse.json([...transfers.values()], { headers: { "Cache-Control": "no-store" } });
}
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (
    !body ||
    body.confirmed !== true ||
    typeof body.connectionId !== "string" ||
    !body.connectionId ||
    typeof body.videoPath !== "string"
  ) {
    return fail("Review the account and confirm the upload first.");
  }
  const { cardId, provider, connectionId, title, description, privacy, madeForKids, text } = body;
  if (provider !== "youtube" && provider !== "x") return fail("Select YouTube or X.");
  if (!readDb().cards.some((c) => c.id === cardId)) return fail("Project no longer exists.", 404);
  if (
    provider === "youtube" &&
    (typeof title !== "string" ||
      !title.trim() ||
      typeof description !== "string" ||
      typeof madeForKids !== "boolean" ||
      !["private", "unlisted", "public"].includes(privacy))
  ) {
    return fail("Provide a title, description, audience and visibility.");
  }
  if (provider === "x" && typeof text !== "string") return fail("Check your post text.");
  const key = provider;
  if (publishing.has(key)) return fail("An upload to this account is already in progress.", 409);
  publishing.add(key);
  const onProgress = (bytes: number, size: number) => {
    transfers.set(key, { cardId, provider, percent: Math.floor((bytes * 100) / size) });
  };
  onProgress(0, 1);
  try {
    // Never substitute the latest render for the file previewed by the creator.
    const videoPath = resolveSafeFile(body.videoPath, ["video"]);
    if (!/\.mp4$/i.test(videoPath)) return fail("Choose an MP4 video.");
    if (!matchesReview(videoPath, body.stamp))
      return fail("The video changed. Reattach it and review the new file.", 409);
    const result =
      provider === "youtube"
        ? await uploadYouTubeVideo(videoPath, {
            title: title.trim(),
            description,
            privacy,
            madeForKids,
            onProgress,
            expectedConnectionId: connectionId,
          })
        : await publishXVideo(videoPath, {
            text: text.trim(),
            onProgress,
            expectedConnectionId: connectionId,
          });
    const visibility = "privacy" in result ? String(result.privacy) : undefined;
    // A local save failure after a successful request must never suggest posting again.
    let recorded = false;
    try {
      recorded = !!updateDb((db) => {
        const card = db.cards.find((c) => c.id === cardId);
        if (!card) return;
        const createdAt = new Date().toISOString();
        card.uploads = [
          { provider, id: result.id, visibility, createdAt },
          ...(card.uploads ?? []),
        ].slice(0, 50);
        card.updatedAt = createdAt;
        return true;
      });
    } catch {
      /* Return the remote receipt even if the workspace became read-only. */
    }
    return NextResponse.json({ id: result.id, url: result.url, visibility, recorded });
  } catch (err) {
    if (err instanceof UnsafePathError) return fail(err.message, err.status);
    return fail(scrubCurrentSecrets(err instanceof Error ? err.message : "Upload failed."), 502);
  } finally {
    transfers.delete(key);
    publishing.delete(key);
  }
}
