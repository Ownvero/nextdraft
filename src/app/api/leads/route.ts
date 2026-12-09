import { NextRequest, NextResponse } from "next/server";
import { addLead, readDb, writeDb } from "@/lib/store";
import type { OutreachLead } from "@/lib/types";

export async function POST(req: NextRequest) {
  const body = (await req.json()) as Partial<OutreachLead>;
  const lead = addLead({
    brand: body.brand?.trim() || "New Brand",
    contactName: body.contactName || "Partnerships",
    contactEmail: body.contactEmail || "",
    category: body.category || "SaaS / Creator Tool",
    estimatedDeal: body.estimatedDeal || "$1,500",
    pitchAngle: body.pitchAngle || "",
    emailSubject: body.emailSubject || "",
    emailBody: body.emailBody || "",
    status: body.status || "draft",
  });
  return NextResponse.json({ lead });
}

export async function PATCH(req: NextRequest) {
  const body = (await req.json()) as Partial<OutreachLead> & { id: string };
  if (!body.id) {
    return NextResponse.json({ error: "Lead id required" }, { status: 400 });
  }
  const db = readDb();
  const idx = db.leads.findIndex((l) => l.id === body.id);
  if (idx === -1) {
    return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  }
  db.leads[idx] = {
    ...db.leads[idx],
    ...body,
    id: db.leads[idx].id,
  };
  writeDb(db);
  return NextResponse.json({ lead: db.leads[idx] });
}

export async function DELETE(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Lead id required" }, { status: 400 });
  }
  const db = readDb();
  db.leads = db.leads.filter((l) => l.id !== id);
  writeDb(db);
  return NextResponse.json({ ok: true });
}
