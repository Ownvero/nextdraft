import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { sandbox } from "../helpers";

let root = "";
let home = "";
let store: typeof import("@/lib/store");

beforeAll(async () => {
  ({ root, home } = sandbox());
  store = await import("@/lib/store");
});

const dbPath = () => path.join(root, "data", "db.json");
const backupPath = () => path.join(home, "Library", "Application Support", "Nextdraft", "db.backup.json");

describe("database persistence", () => {
  it("creates the database with owner-only permissions", () => {
    const db = store.readDb();
    db.settings.onboardingCompleted = true;
    db.cards.push({ id: "c1", title: "Real work" } as never);
    store.writeDb(db);
    expect(fs.statSync(dbPath()).mode & 0o777).toBe(0o600);
    expect(fs.statSync(backupPath()).mode & 0o777).toBe(0o600);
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
