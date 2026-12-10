import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { MP4_HEADER, sandbox } from "../helpers";

let root = "";
let home = "";
let mod: typeof import("@/lib/safe-paths");

beforeAll(async () => {
  ({ root, home } = sandbox());
  mod = await import("@/lib/safe-paths");
});

describe("safe file resolution", () => {
  it("accepts a real MP4", () => {
    const f = path.join(root, "clip.mp4");
    fs.writeFileSync(f, MP4_HEADER);
    expect(mod.resolveSafeFile(f, ["video"])).toBe(f);
  });

  it("rejects relative paths", () => {
    expect(() => mod.resolveSafeFile("clip.mp4", ["video"])).toThrow(/absolute/);
  });

  it("rejects a symlink named .mp4 that points at a secret file", () => {
    const secret = path.join(home, "id_rsa");
    fs.writeFileSync(secret, "-----BEGIN OPENSSH PRIVATE KEY-----");
    const link = path.join(root, "innocent.mp4");
    fs.symlinkSync(secret, link);
    expect(() => mod.resolveSafeFile(link, ["video"])).toThrow(/Unsupported file type/);
  });

  it("rejects a text file renamed to .mp4", () => {
    const f = path.join(root, "fake.mp4");
    fs.writeFileSync(f, "not really a video at all, just text");
    expect(() => mod.resolveSafeFile(f, ["video"])).toThrow(/do not look like a video/);
  });

  it("rejects disallowed kinds and empty files", () => {
    const f = path.join(root, "a.mp4");
    fs.writeFileSync(f, MP4_HEADER);
    expect(() => mod.resolveSafeFile(f, ["image"])).toThrow(/Unsupported/);
    const empty = path.join(root, "empty.mp4");
    fs.writeFileSync(empty, "");
    expect(() => mod.resolveSafeFile(empty, ["video"])).toThrow(/empty/);
  });

  it("rejects directories as files and Library/hidden folders as footage", () => {
    const lib = path.join(home, "Library", "Keychains");
    fs.mkdirSync(lib, { recursive: true });
    expect(() => mod.resolveSafeDirectory(lib)).toThrow(/Library/);
    const ssh = path.join(home, ".ssh");
    fs.mkdirSync(ssh);
    expect(() => mod.resolveSafeFootage(ssh)).toThrow(/Hidden/);
    const movies = path.join(home, "Movies");
    fs.mkdirSync(movies);
    expect(mod.resolveSafeFootage(movies)).toBe(movies);
  });

  it("isInside does not treat sibling prefixes as inside", () => {
    fs.mkdirSync(path.join(root, "media"));
    fs.mkdirSync(path.join(root, "media-evil"));
    const f = path.join(root, "media-evil", "x.mp4");
    fs.writeFileSync(f, MP4_HEADER);
    expect(mod.isInside(f, path.join(root, "media"))).toBe(false);
  });
});
