import { finishYouTube, YouTubeError } from "@/lib/youtube-publish";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  let text =
    "YouTube connected. Close this tab and return to Nextdraft. Check the channel before uploading.";
  let status = 200;
  try {
    await finishYouTube(req);
  } catch (err) {
    status = 400;
    text =
      err instanceof YouTubeError
        ? err.message
        : "YouTube sign-in failed. Try connecting again in Nextdraft.";
  }
  // A system browser can reach this route without a Nextdraft cookie. Do not
  // expose credentials, names, session links or any provider-controlled text.
  return new Response(text, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
