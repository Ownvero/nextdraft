import { NextRequest, NextResponse } from "next/server";
import { approveBrief, draftBrief, HandoffError } from "@/lib/handoff";
import { scrubCurrentSecrets } from "@/lib/server-redact";

export const dynamic = "force-dynamic";

/** { action: "draft" } shows what could be handed off. { action: "approve" } saves what the creator chose. */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  try {
    if (body.action === "draft") return NextResponse.json(await draftBrief(body.jobId, body.cardId));
    if (body.action === "approve") return NextResponse.json({ brief: await approveBrief(body) });
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not prepare the editing brief.";
    return NextResponse.json({ error: scrubCurrentSecrets(message) }, { status: err instanceof HandoffError ? err.status : 500 });
  }
}
