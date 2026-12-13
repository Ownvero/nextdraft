import { beginYouTube, disconnectYouTube, youtubeStatus, YouTubeError } from "@/lib/youtube-publish";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function respond(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
}

function failure(error: unknown) {
  if (error instanceof YouTubeError) return respond({ error: error.message }, 400);
  return respond({ error: "Could not access local YouTube settings." }, 500);
}

export async function GET(req: Request) {
  try {
    return respond(youtubeStatus(req));
  } catch (err) {
    return failure(err);
  }
}

export async function POST(req: Request) {
  try {
    return respond(beginYouTube(req, await req.json().catch(() => ({}))));
  } catch (err) {
    return failure(err);
  }
}

export async function DELETE() {
  try {
    disconnectYouTube();
    return respond({ connected: false });
  } catch (err) {
    return failure(err);
  }
}
