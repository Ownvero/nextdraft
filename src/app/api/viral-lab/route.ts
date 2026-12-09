import { NextRequest, NextResponse } from "next/server";
import {
  runEngagementPack,
  runFormatTeardown,
  runHookRanker,
  runScriptFromHook,
} from "@/lib/viral-lab";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action: "teardown" | "hooks" | "script" | "engagement";
      cardId?: string;
      referenceUrl?: string;
      yourTopic?: string;
      manualTranscript?: string;
      selectedHook?: string;
      durationSec?: number;
      ctaKeyword?: string;
    };

    if (body.action === "teardown") {
      const result = await runFormatTeardown({
        cardId: body.cardId,
        referenceUrl: body.referenceUrl,
        yourTopic: body.yourTopic,
        manualTranscript: body.manualTranscript,
      });
      return NextResponse.json(result);
    }

    if (!body.cardId) {
      return NextResponse.json({ error: "cardId is required" }, { status: 400 });
    }

    if (body.action === "hooks") {
      const result = await runHookRanker({
        cardId: body.cardId,
        topicOverride: body.yourTopic,
      });
      return NextResponse.json(result);
    }

    if (body.action === "script") {
      if (!body.selectedHook?.trim()) {
        return NextResponse.json(
          { error: "Select a hook first" },
          { status: 400 }
        );
      }
      const result = await runScriptFromHook({
        cardId: body.cardId,
        selectedHook: body.selectedHook.trim(),
        durationSec: body.durationSec,
      });
      return NextResponse.json(result);
    }

    if (body.action === "engagement") {
      const result = await runEngagementPack({
        cardId: body.cardId,
        ctaKeyword: body.ctaKeyword,
      });
      return NextResponse.json(result);
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Viral Lab step failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
