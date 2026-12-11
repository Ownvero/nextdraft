import fs from "node:fs";
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";
import { sandbox } from "../helpers";

let root = "";
let session: typeof import("@/lib/session");

beforeAll(async () => {
  ({ root } = sandbox());
  session = await import("@/lib/session");
});

describe("local session token", () => {
  it("creates a 256-bit token readable only by the owner and reuses it", () => {
    const t1 = session.getOrCreateSessionToken(root);
    expect(t1).toMatch(/^[a-f0-9]{64}$/);
    // Windows has no POSIX file modes; files inherit the profile ACL.
    if (process.platform !== "win32") expect(fs.statSync(session.sessionTokenPath(root)).mode & 0o777).toBe(0o600);
    expect(session.getOrCreateSessionToken(root)).toBe(t1);
  });

  it("compares tokens strictly", () => {
    const t = session.getOrCreateSessionToken(root);
    expect(session.tokensMatch(t, t)).toBe(true);
    expect(session.tokensMatch(t.slice(0, 63) + "0", t)).toBe(t.endsWith("0"));
    expect(session.tokensMatch("", t)).toBe(false);
    expect(session.tokensMatch(null, t)).toBe(false);
    expect(session.tokensMatch("A".repeat(64), t)).toBe(false);
  });

  it("lets the wrapper verify its own server without sending or receiving a session token", async () => {
    const { middleware } = await import("@/middleware");
    const challenge = "0123456789abcdef0123456789abcdef";
    const url = `http://localhost:3000/api/session/probe?challenge=${challenge}`;
    const response = middleware(new NextRequest(url, { headers: { host: "localhost:3000" } }));
    const token = session.getOrCreateSessionToken(root);
    const proof = response.headers.get("x-nextdraft-wrapper-proof");
    expect(response.status).toBe(200);
    expect(proof).toBe(session.makeWrapperProof(token, challenge));
    expect(proof).not.toBe(token);
    expect(proof).not.toBe(session.makeWrapperProof(token, "a".repeat(32)));
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("");
    expect(response.headers.has("set-cookie")).toBe(false);
    const invalid = middleware(new NextRequest("http://localhost:3000/api/session/probe", { headers: { host: "localhost:3000" } }));
    expect(invalid.status).toBe(400);
    expect(invalid.headers.has("x-nextdraft-wrapper-proof")).toBe(false);
  });
});
