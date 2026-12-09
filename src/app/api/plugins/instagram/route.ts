import { NextResponse } from "next/server";
import { fetchLiveInstagramData } from "@/lib/instagram";

export const dynamic = "force-dynamic";

export async function GET() {
  const result = await fetchLiveInstagramData();
  const status = result.connected ? 200 : 400;
  return NextResponse.json(result, { status });
}
