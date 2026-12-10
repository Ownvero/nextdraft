import { NextResponse } from "next/server";
import { buildTikTokAuthUrl, fetchLiveTikTokData } from "@/lib/tiktok";
import { scrubCurrentSecrets } from "@/lib/server-redact";

export const runtime = "nodejs";

export async function GET() {
  const result = await fetchLiveTikTokData();
  return NextResponse.json(result);
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { action?: string };
    if (body.action === "auth_url") {
      const url = buildTikTokAuthUrl();
      return NextResponse.json({ url });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: scrubCurrentSecrets(err instanceof Error ? err.message : "TikTok auth error") },
      { status: 400 }
    );
  }
}
