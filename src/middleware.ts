import { NextRequest, NextResponse } from "next/server";

const LOCAL_HOST_RE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
const LOCAL_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (!pathname.startsWith("/api/")) {
    return NextResponse.next();
  }

  // One-time token Instagram Reels temp tunnel is fetched externally by Meta's servers
  if (pathname.startsWith("/api/media/ig-temp/")) {
    return NextResponse.next();
  }

  // 1. Prevent DNS rebinding: require a localhost Host header
  const host = (req.headers.get("host") || "").trim();
  if (!LOCAL_HOST_RE.test(host)) {
    return NextResponse.json(
      { error: "Forbidden: API is restricted to localhost." },
      { status: 403 }
    );
  }

  // OAuth browser redirects (GET) arrive from external providers (e.g. TikTok)
  const isOAuthCallback =
    req.method === "GET" &&
    /^\/api\/plugins\/[^/]+\/callback$/.test(pathname);
  if (isOAuthCallback) {
    return NextResponse.next();
  }

  // 2. Prevent cross-site browser requests (CSRF / malicious tab calling localhost:3000)
  const origin = req.headers.get("origin");
  if (origin && !LOCAL_ORIGIN_RE.test(origin)) {
    return NextResponse.json(
      { error: "Forbidden: cross-origin API request blocked." },
      { status: 403 }
    );
  }

  const fetchSite = (req.headers.get("sec-fetch-site") || "").toLowerCase();
  if (fetchSite === "cross-site") {
    return NextResponse.json(
      { error: "Forbidden: cross-site API request blocked." },
      { status: 403 }
    );
  }

  // 3. For state-changing requests, also reject non-localhost Referer if present
  if (req.method !== "GET" && req.method !== "HEAD") {
    const referer = req.headers.get("referer");
    if (referer) {
      try {
        const refOrigin = new URL(referer).origin;
        if (!LOCAL_ORIGIN_RE.test(refOrigin)) {
          return NextResponse.json(
            { error: "Forbidden: cross-origin referer blocked." },
            { status: 403 }
          );
        }
      } catch {
        return NextResponse.json(
          { error: "Forbidden: invalid referer." },
          { status: 403 }
        );
      }
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/api/:path*"],
};
