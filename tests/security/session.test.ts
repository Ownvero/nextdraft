import fs from "node:fs";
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
    expect(fs.statSync(session.sessionTokenPath(root)).mode & 0o777).toBe(0o600);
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
});
