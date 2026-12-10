import { NextRequest, NextResponse } from "next/server";
import { exchangeTikTokCode } from "@/lib/tiktok";
import { createSecretScrubber } from "@/lib/redact";
import { readDb } from "@/lib/store";

export const runtime = "nodejs";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderStatusHtml(
  ok: boolean,
  rawTitle: string,
  rawDetail: string,
  rawStudioName = "Creator Studio"
): NextResponse {
  // Every value can contain provider- or URL-supplied text: escape it all.
  const title = escapeHtml(rawTitle.slice(0, 200));
  const detail = escapeHtml(rawDetail.slice(0, 500));
  const studioName = escapeHtml(rawStudioName.slice(0, 80));
  const accent = ok ? "#16a34a" : "#dc2626";
  const badge = ok ? "Connected" : "Connection Failed";
  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${studioName} | ${badge}</title>
  <style>
    body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center;
           background:#f3f5f8; color:#0f172a; font-family:-apple-system,BlinkMacSystemFont,"Inter",sans-serif; padding:24px; }
    .card { max-width:440px; width:100%; background:#fff; border:1px solid rgba(15,23,42,0.1);
            border-radius:20px; padding:28px; box-shadow:0 12px 32px rgba(15,23,42,0.08); text-align:center; }
    .pill { display:inline-block; padding:4px 12px; border-radius:999px; font-size:12px; font-weight:600;
            color:#fff; background:${accent}; margin-bottom:14px; }
    h1 { margin:0 0 8px; font-size:20px; font-weight:700; }
    p { margin:0 0 20px; font-size:14px; color:#526071; line-height:1.5; }
    .btn { display:inline-block; padding:10px 18px; border-radius:10px; background:#0B1728; color:#fff;
           text-decoration:none; font-size:13px; font-weight:600; cursor:pointer; border:none; }
  </style>
</head>
<body>
  <div class="card">
    <div class="pill">${badge}</div>
    <h1>${title}</h1>
    <p>${detail}</p>
    <button class="btn" onclick="window.close()">Close This Tab</button>
  </div>
</body>
</html>`;
  return new NextResponse(html, {
    status: ok ? 200 : 400,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // Only the inline close-button handler and inline styles are allowed.
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      "Referrer-Policy": "no-referrer",
    },
  });
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const error = searchParams.get("error");
  const errorDesc = searchParams.get("error_description");

  const db = readDb();
  const scrub = createSecretScrubber(db.settings, [code, state]);
  const studioName = db.settings.profile?.studioName?.trim() || "Creator Studio";
  const ttHandle = db.settings.plugins.tiktok.handle?.trim() || "TikTok";

  if (error || !code) {
    return renderStatusHtml(
      false,
      "TikTok Authorization Canceled",
      scrub(errorDesc || error || "TikTok did not return an authorization code."),
      studioName
    );
  }

  const result = await exchangeTikTokCode(code, state).catch(() => ({
    ok: false,
    error: "Could not finish the TikTok token exchange. Try connecting again from Plugins.",
  }));
  if (!result.ok) {
    return renderStatusHtml(
      false,
      "TikTok Token Exchange Failed",
      scrub(result.error || `Please double-check your Sandbox Client Key and Sandbox Client Secret in ${studioName} -> Plugins -> TikTok.`),
      studioName
    );
  }

  return renderStatusHtml(
    true,
    `TikTok Connected to ${studioName}`,
    `Your ${ttHandle} account is linked. You can close this browser tab and click Sync Live in the app.`,
    studioName
  );
}
