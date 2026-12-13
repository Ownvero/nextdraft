import fs from "node:fs";
import { NextResponse } from "next/server";
import { resolveSafeFile, UnsafePathError } from "@/lib/safe-paths";
import { reviewStamp } from "@/lib/video-review";

export async function POST(request: Request) {
  try {
    const video = resolveSafeFile((await request.json()).videoPath, ["video"]);
    if (!/\.mp4$/i.test(video)) throw new UnsafePathError("Select an MP4 video.");
    return NextResponse.json({ stamp: reviewStamp(video), bytes: fs.statSync(video).size });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof UnsafePathError ? e.message : "Cannot read this video." },
      { status: 400 },
    );
  }
}
