import { NextRequest, NextResponse } from "next/server";
import { writeBrainFile } from "@/lib/store";

export const dynamic = "force-dynamic";

interface BrainSetupPayload {
  creatorName?: string;
  aboutAndPillars?: string;
  voiceAndStyle?: string;
  audience?: string;
  visualTaste?: string;
  sponsorshipsAndBoundaries?: string;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as BrainSetupPayload;
    const name = body.creatorName?.trim() || "Creator";
    const written: string[] = [];

    if (body.aboutAndPillars?.trim()) {
      const md = [
        `# ${name} - Creator Brain`,
        "",
        "## About & Content Pillars",
        body.aboutAndPillars.trim(),
        body.sponsorshipsAndBoundaries?.trim()
          ? `\n## Boundaries & Commercial Notes\n${body.sponsorshipsAndBoundaries.trim()}`
          : "",
      ]
        .filter(Boolean)
        .join("\n");
      writeBrainFile("memory.md", md + "\n");
      written.push("memory.md");
    }

    if (body.voiceAndStyle?.trim()) {
      const md = [
        "# Voice & Delivery",
        "",
        body.voiceAndStyle.trim(),
      ].join("\n");
      writeBrainFile("voice.md", md + "\n");
      written.push("voice.md");
    }

    if (body.audience?.trim()) {
      const md = [
        "# Target Audience",
        "",
        body.audience.trim(),
      ].join("\n");
      writeBrainFile("audience.md", md + "\n");
      written.push("audience.md");
    }

    if (body.visualTaste?.trim()) {
      const md = [
        "# Visual & Editing Style",
        "",
        body.visualTaste.trim(),
      ].join("\n");
      writeBrainFile("visual-style.md", md + "\n");
      written.push("visual-style.md");
    }

    if (body.sponsorshipsAndBoundaries?.trim()) {
      const md = [
        "# Sponsorships & Boundaries",
        "",
        body.sponsorshipsAndBoundaries.trim(),
      ].join("\n");
      writeBrainFile("sponsorships.md", md + "\n");
      written.push("sponsorships.md");
    }

    return NextResponse.json({ ok: true, written });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save Brand Brain" },
      { status: 500 }
    );
  }
}
