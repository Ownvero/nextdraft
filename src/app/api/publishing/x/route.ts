import { NextResponse } from "next/server";
import { beginXAuthorization, disconnectX, xRedirectUri, xStatus } from "@/lib/x-publish";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };

export function GET(req: Request) {
  try {
    return NextResponse.json({ ...xStatus(), redirectUri: xRedirectUri(req.url) }, { headers });
  } catch {
    return NextResponse.json({ error: "Cannot read X settings." }, { headers, status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const { clientId } = await req.json();
    return NextResponse.json({ url: beginXAuthorization(clientId, req.url) }, { headers });
  } catch {
    return NextResponse.json(
      { error: "Enter a valid X Native App OAuth 2.0 Client ID and check folder permissions." },
      { headers, status: 400 },
    );
  }
}

export function DELETE() {
  try {
    disconnectX();
    return NextResponse.json({ connected: false }, { headers });
  } catch {
    return NextResponse.json({ error: "Could not clear the X connection." }, { headers, status: 500 });
  }
}
