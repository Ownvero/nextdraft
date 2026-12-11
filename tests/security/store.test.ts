import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { sandbox } from "../helpers";
import { appDataDir } from "@/lib/platform";

let root = "";
let home = "";
let store: typeof import("@/lib/store");

beforeAll(async () => {
  ({ root, home } = sandbox());
  store = await import("@/lib/store");
});

const dbPath = () => path.join(root, "data", "db.json");
const backupPath = () => path.join(appDataDir("Nextdraft", process.platform, process.env, home), "db.backup.json");

describe("database persistence", () => {
  it("creates the database with owner-only permissions", () => {
    const db = store.readDb();
    db.settings.onboardingCompleted = true;
    db.cards.push({ id: "c1", title: "Real work" } as never);
    store.writeDb(db);
    // Windows has no POSIX file modes; files inherit the profile ACL.
    if (process.platform !== "win32") expect(fs.statSync(dbPath()).mode & 0o777).toBe(0o600);
    if (process.platform !== "win32") expect(fs.statSync(backupPath()).mode & 0o777).toBe(0o600);
  });

  it("recovers from the backup when db.json is corrupt, keeping a copy of the damaged file", () => {
    fs.writeFileSync(dbPath(), "{ this is not json");
    const db = store.readDb();
    expect(db.cards.map((c) => c.id)).toContain("c1");
    const corrupt = fs.readdirSync(path.join(root, "data")).filter((f) => f.includes(".corrupt."));
    expect(corrupt.length).toBe(1);
  });

  it("refuses to replace the user's data with seed state when nothing is recoverable", () => {
    fs.writeFileSync(backupPath(), "garbage");
    fs.writeFileSync(dbPath(), "{ broken");
    expect(() => store.readDb()).toThrow(store.DbRecoveryError);
    // The damaged file is still there, untouched.
    expect(fs.readFileSync(dbPath(), "utf-8")).toBe("{ broken");
  });

  it("never overwrites a backup holding real data with an empty state", () => {
    fs.rmSync(dbPath());
    const real = JSON.stringify({ cards: [{ id: "keep" }], settings: { onboardingCompleted: true } });
    fs.writeFileSync(backupPath(), real);
    // A fresh start restores from the backup instead of seeding.
    const db = store.readDb();
    expect(db.cards.map((c) => c.id)).toEqual(["keep"]);
    // Writing an empty state must leave the backup intact.
    const empty = { ...db, cards: [], messages: [], leads: [], videoJobs: [], settings: { ...db.settings, onboardingCompleted: false } };
    store.writeDb(empty);
    expect(JSON.parse(fs.readFileSync(backupPath(), "utf-8")).cards[0].id).toBe("keep");
  });
});

describe("Postiz removal", () => {
  it("drops a stored Postiz URL and API key on the next write", () => {
    const legacy = JSON.parse(fs.readFileSync(backupPath(), "utf-8"));
    legacy.settings = { ...legacy.settings, onboardingCompleted: true, postizApiUrl: "https://api.postiz.com", postizApiKey: "FAKE-POSTIZ-KEY-VALUE" };
    legacy.cards = [{ id: "p1", title: "Old", postizPostId: "123" }];
    fs.writeFileSync(dbPath(), JSON.stringify(legacy));
    store.writeDb(store.readDb());
    const onDisk = fs.readFileSync(dbPath(), "utf-8");
    expect(onDisk).not.toContain("FAKE-POSTIZ-KEY-VALUE");
    expect(onDisk).not.toContain("postiz");
  });
});

describe("provider updates", () => {
  it("commits a completed authorization without overwriting a simultaneous project update", async () => {
    const { exchangeTikTokCode } = await import("@/lib/tiktok");
    store.updateDb((db) => {
      Object.assign(db.settings.plugins.tiktok, {
        clientKey: "test-client",
        clientSecret: "test-client-secret",
        oauthState: "test-state",
        codeVerifier: "test-verifier",
      });
      return true;
    });
    const provider = vi.fn<typeof fetch>().mockImplementation(() => {
      store.updateDb((db) => {
        db.cards.push({ id: "concurrent-card", title: "Concurrent edit" } as never);
        return true;
      });
      return Promise.resolve(Response.json({ access_token: "test-new-access" }));
    });
    vi.stubGlobal("fetch", provider);
    try {
      await expect(exchangeTikTokCode("test-code", "test-state")).resolves.toEqual({ ok: true });
      const db = store.readDb();
      expect(db.cards.map((card) => card.id)).toContain("concurrent-card");
      expect(db.settings.plugins.tiktok.accessToken).toBe("test-new-access");
      expect(db.settings.plugins.tiktok.codeVerifier).toBeUndefined();
      await expect(exchangeTikTokCode("test-code", "test-state")).resolves.toMatchObject({ ok: false });
      expect(provider).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("coalesces parallel refreshes and keeps a newer connection", async () => {
    const { getValidTikTokAccessToken } = await import("@/lib/tiktok");
    store.updateDb((db) => {
      Object.assign(db.settings.plugins.tiktok, {
        clientKey: "test-client",
        clientSecret: "test-client-secret",
        accessToken: "test-old-access",
        refreshToken: "test-old-refresh",
        expiresAt: Date.now(),
      });
      return true;
    });
    let completeRefresh!: (response: Response) => void;
    const outgoing = new Promise<Response>((resolve) => { completeRefresh = resolve; });
    const provider = vi.fn<typeof fetch>().mockReturnValue(outgoing);
    vi.stubGlobal("fetch", provider);
    try {
      const firstRefresh = getValidTikTokAccessToken();
      const secondRefresh = getValidTikTokAccessToken();
      store.updateDb((db) => {
        db.settings.plugins.tiktok.accessToken = "test-newer-access";
        return true;
      });
      completeRefresh(Response.json({ access_token: "test-stale-access" }));
      await expect(Promise.all([firstRefresh, secondRefresh])).resolves.toEqual([
        "test-newer-access", "test-newer-access",
      ]);
      expect(provider).toHaveBeenCalledTimes(1);
      expect(store.readDb().settings.plugins.tiktok.accessToken).toBe("test-newer-access");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
