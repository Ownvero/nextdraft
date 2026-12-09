import { NextRequest, NextResponse } from "next/server";
import { writeBrainFile, writePersonaFile, writeSkillFile } from "@/lib/store";

export async function PUT(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      filename?: string;
      content?: string;
      folder?: "brain" | "skills" | "personas";
    };
    if (!body.filename || typeof body.content !== "string") {
      return NextResponse.json(
        { error: "filename and content are required" },
        { status: 400 }
      );
    }
    if (body.folder === "skills") {
      writeSkillFile(body.filename, body.content);
    } else if (body.folder === "personas") {
      writePersonaFile(body.filename, body.content);
    } else {
      writeBrainFile(body.filename, body.content);
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save file";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
