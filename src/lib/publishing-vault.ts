import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// Keep OAuth secrets out of the project database, agent context and media
// endpoints. Use the owner's profile ACL on Windows and owner-only modes on Unix.
export function publishingVault<T extends object>(provider: "x" | "youtube") {
  function location() {
    const data = path.resolve("data");
    const directory = path.join(data, "publishing");
    const file = path.join(directory, provider + ".oauth");
    for (const entry of [data, directory, file]) {
      if (fs.lstatSync(entry, { throwIfNoEntry: false })?.isSymbolicLink()) {
        throw new Error("Cannot use a symbolic link for publishing credentials.");
      }
    }
    return file;
  }

  function read(): T {
    const file = location();
    if (!fs.existsSync(file)) return {} as T;
    try {
      const data = JSON.parse(fs.readFileSync(file, "utf8"));
      if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error();
      return data;
    } catch {
      throw new Error("Cannot read the publishing connection. Disconnect it and sign in again.");
    }
  }

  function save(value: T) {
    const file = location();
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const temp = file + "." + randomBytes(12).toString("hex") + ".tmp";
    try {
      fs.writeFileSync(temp, JSON.stringify(value), { flag: "wx", mode: 0o600 });
      fs.renameSync(temp, file);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }

  function clear() {
    fs.rmSync(location(), { force: true });
  }

  return { read, save, clear };
}
