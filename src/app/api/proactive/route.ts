import { NextRequest, NextResponse } from "next/server";
import { readDb, writeDb } from "@/lib/store";
import { redactSettings } from "@/lib/redact";
import { scrubCurrentSecrets } from "@/lib/server-redact";
import {
  ensureProactiveWatcherStarted,
  runProactiveCheckNow,
  sendAlertReplyViaGmail,
  triagePartnershipEmail,
} from "@/lib/proactive-watcher";

export const dynamic = "force-dynamic";

export async function GET() {
  ensureProactiveWatcherStarted();
  const db = readDb();
  return NextResponse.json({
    alerts: db.alerts,
    proactive: redactSettings(db.settings).proactive,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action:
        | "check-now"
        | "simulate"
        | "reply"
        | "mark-replied"
        | "dismiss"
        | "delete";
      alertId?: string;
      toEmail?: string;
      subject?: string;
      body?: string;
      inReplyTo?: string;
    };

    if (body.action === "check-now") {
      ensureProactiveWatcherStarted();
      const result = await runProactiveCheckNow();
      return NextResponse.json(result);
    }

    if (body.action === "simulate") {
      const db = readDb();
      const creatorName = db.settings.profile?.creatorName?.trim() || "there";
      const alert = await triagePartnershipEmail({
        messageId: `sim-${Date.now()}@dji.com`,
        fromName: "Hannah from DJI Creator Partnerships",
        fromEmail: "partnerships@dji.com",
        subject: "Paid Creator Partnership: DJI Osmo Pocket 4 Launch Campaign",
        date: new Date().toISOString(),
        body: `Hi ${creatorName},\n\nWe loved your recent storytelling Reels! We're launching a creator campaign next month for the Osmo Pocket 4 and would love to partner with you on a YouTube Short + Instagram Reel + TikTok bundle.\n\nCould you share your rates and availability for a 45-60 second integration?\n\nBest,\nHannah`,
      });
      return NextResponse.json({ alert });
    }

    if (body.action === "reply") {
      if (!body.alertId || !body.toEmail || !body.subject || !body.body) {
        return NextResponse.json(
          { error: "alertId, toEmail, subject, and body are required" },
          { status: 400 }
        );
      }
      const res = await sendAlertReplyViaGmail({
        alertId: body.alertId,
        toEmail: body.toEmail,
        subject: body.subject,
        body: body.body,
        inReplyTo: body.inReplyTo,
      });
      return NextResponse.json(res);
    }

    if (body.action === "mark-replied" && body.alertId) {
      const db = readDb();
      const idx = db.alerts.findIndex((a) => a.id === body.alertId);
      if (idx !== -1) {
        db.alerts[idx].status = "replied";
        writeDb(db);
      }
      return NextResponse.json({ ok: true });
    }

    if (body.action === "dismiss" && body.alertId) {
      const db = readDb();
      const idx = db.alerts.findIndex((a) => a.id === body.alertId);
      if (idx !== -1) {
        db.alerts[idx].status = "dismissed";
        writeDb(db);
      }
      return NextResponse.json({ ok: true });
    }

    if (body.action === "delete" && body.alertId) {
      const db = readDb();
      db.alerts = (db.alerts || []).filter((a) => a.id !== body.alertId);
      writeDb(db);
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Proactive action failed";
    return NextResponse.json({ error: scrubCurrentSecrets(message) }, { status: 500 });
  }
}
