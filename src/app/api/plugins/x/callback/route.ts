import { completeXAuthorization, XPublishError } from "@/lib/x-publish";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = {
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
  "Content-Type": "text/plain; charset=utf-8",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
};

export async function GET(req: Request) {
  try {
    await completeXAuthorization(req.url);
    return new Response("X connected. You can close this tab and return to Nextdraft.", { headers });
  } catch (error) {
    const message = error instanceof XPublishError ? error.message : "X connection failed.";
    return new Response(message + " Return to Nextdraft and try again.", { status: 400, headers });
  }
}
