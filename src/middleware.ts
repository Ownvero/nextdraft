import { NextRequest, NextResponse } from "next/server";
import {
  SESSION_COOKIE,
  SESSION_HEADER,
  SESSION_QUERY_PARAM,
  getOrCreateSessionToken,
  makeWrapperProof,
  tokensMatch,
} from "@/lib/session";

const LOCAL_HOST_RE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
const LOCAL_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

// OAuth providers redirect the user's system browser here (no session cookie);
// these routes are protected by a single-use OAuth state check instead.
const OAUTH_CALLBACK_RE = /^\/api\/plugins\/[^/]+\/callback$/;

function forbidden(message: string, isApi: boolean) {
  return isApi
    ? NextResponse.json({ error: message }, { status: 403 })
    : new NextResponse(message, { status: 403, headers: { "content-type": "text/plain" } });
}

function signInRequired(isApi: boolean) {
  if (isApi) {
    return NextResponse.json(
      { error: "Unauthorized: open Nextdraft from the app or the sign-in link printed by npm run dev." },
      { status: 401 }
    );
  }
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Nextdraft</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:-apple-system,sans-serif;background:#0B1728;color:#EAF2F5}
.b{max-width:440px;padding:24px;text-align:center;line-height:1.5}code{background:#172739;padding:2px 6px;border-radius:6px}</style></head>
<body><div class="b"><h1 style="font-size:18px">Sign-in link required</h1>
<p>Open Nextdraft from <code>Nextdraft.app</code>, or use the sign-in link printed in the terminal by <code>npm run dev</code>.</p></div></body></html>`;
  return new NextResponse(html, { status: 401, headers: { "content-type": "text/html; charset=utf-8" } });
}

export function middleware(req: NextRequest) {
  const { pathname, searchParams } = req.nextUrl;
  const isApi = pathname.startsWith("/api/");

  // 1. Prevent DNS rebinding and tunnel exposure: only answer to a localhost Host header.
  const host = (req.headers.get("host") || "").trim();
  if (!LOCAL_HOST_RE.test(host)) {
    return forbidden("Forbidden: Nextdraft only answers on localhost.", isApi);
  }

  if (req.method === "GET" && OAUTH_CALLBACK_RE.test(pathname)) {
    return NextResponse.next();
  }

  // 2. Prevent cross-site browser requests (CSRF, or a malicious tab calling localhost).
  const origin = req.headers.get("origin");
  if (origin && !LOCAL_ORIGIN_RE.test(origin)) {
    return forbidden("Forbidden: cross-origin request blocked.", isApi);
  }
  const fetchSite = (req.headers.get("sec-fetch-site") || "").toLowerCase();
  if (isApi && fetchSite === "cross-site") {
    return forbidden("Forbidden: cross-site request blocked.", isApi);
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    const referer = req.headers.get("referer");
    if (referer) {
      try {
        if (!LOCAL_ORIGIN_RE.test(new URL(referer).origin)) {
          return forbidden("Forbidden: cross-origin referer blocked.", isApi);
        }
      } catch {
        return forbidden("Forbidden: invalid referer.", isApi);
      }
    }
  }

  // 3. Local session: the owner's browser or the Nextdraft.app wrapper only.
  let expected: string;
  try {
    expected = getOrCreateSessionToken();
  } catch {
    return NextResponse.json({ error: "Session store unavailable." }, { status: 500 });
  }

  // The Mac wrapper checks it is talking to its own studio before sending a token.
  if (pathname === "/api/session/probe" && req.method === "GET") {
    const proof = makeWrapperProof(expected, searchParams.get("challenge"));
    if (!proof) return new NextResponse(null, { status: 400 });
    return new NextResponse(null, {
      headers: { "cache-control": "no-store", "x-nextdraft-wrapper-proof": proof },
    });
  }

  const queryToken = searchParams.get(SESSION_QUERY_PARAM);
  if (!isApi && req.method === "GET" && queryToken) {
    if (!tokensMatch(queryToken, expected)) return signInRequired(false);
    // Not a 3xx: Next rewrites 127.0.0.1 to localhost in redirect URLs, and
    // cookies for the two hosts are separate. A relative meta refresh keeps
    // the browser on the host it used and drops the token from the URL.
    const params = new URLSearchParams(searchParams);
    params.delete(SESSION_QUERY_PARAM);
    const qs = params.toString();
    const target = `${req.nextUrl.pathname}${qs ? `?${qs}` : ""}`
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;");
    const res = new NextResponse(
      `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${target}"><title>Signing in…</title><p>Signing in to Nextdraft…</p>`,
      {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
        },
      }
    );
    res.cookies.set(SESSION_COOKIE, expected, {
      httpOnly: true,
      sameSite: "strict",
      path: "/",
      secure: false, // plain-http loopback only
      maxAge: 60 * 60 * 24 * 30,
    });
    res.headers.set("referrer-policy", "no-referrer");
    return res;
  }

  const presented =
    req.cookies.get(SESSION_COOKIE)?.value ?? req.headers.get(SESSION_HEADER) ?? null;
  if (!tokensMatch(presented, expected)) {
    return signInRequired(isApi);
  }

  const res = NextResponse.next();
  res.headers.set("x-frame-options", "DENY");
  res.headers.set("x-content-type-options", "nosniff");
  res.headers.set("referrer-policy", "no-referrer");
  return res;
}

export const config = {
  runtime: "nodejs",
  // Everything except Next's static build assets and the public brand files.
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico|nextdraft-[a-z-]+\\.(?:svg|png)).*)"],
};
