import { NextResponse } from "next/server";
import { fetchLiveTwitterData } from "@/lib/twitter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const data = await fetchLiveTwitterData();
  return NextResponse.json(data);
}
