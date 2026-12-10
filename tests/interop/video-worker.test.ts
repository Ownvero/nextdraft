import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DatabaseState, RoleModelConfig, VideoJob } from "@/lib/types";

const mocked = vi.hoisted(() => ({
  spawn: vi.fn(),
  readDb: vi.fn<() => DatabaseState>(),
  makeId: vi.fn<(prefix: string) => string>(),
  root: "",
}));

vi.mock("node:child_process", async (importOriginal) => ({
  ...await importOriginal<typeof import("node:child_process")>(),
  spawn: mocked.spawn,
}));
vi.mock("@/lib/store", () => ({
  addCard: vi.fn(),
  makeId: mocked.makeId,
  readBrainFiles: () => [],
  readDb: mocked.readDb,
  writeDb: vi.fn(),
}));
vi.mock("@/lib/video-engine", async () => {
  mocked.root = fs.mkdtempSync(path.join(os.tmpdir(), "nextdraft-video-worker-"));
  return { MEDIA_ROOT: mocked.root, probeVideo: async () => ({ duration: 3 }) };
});

import {
  recoverInterruptedVideoJobs,
  retryAutonomousVideoJob,
  reviseAutonomousVideoJob,
  startAutonomousVideoJob,
} from "@/lib/video-jobs";

function childProcess() {
  return Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: vi.fn(),
  });
}

let db: DatabaseState;
let child: ReturnType<typeof childProcess>;
const editor = (provider: RoleModelConfig["provider"], model: string) => {
  db.settings.roleModels.editor = { provider, model };
};

beforeEach(() => {
  db = { settings: { roleModels: {} }, videoJobs: [], cards: [], messages: [] } as unknown as DatabaseState;
  mocked.readDb.mockReturnValue(db);
  let id = 0;
  mocked.makeId.mockImplementation((prefix) => `${prefix}-${++id}`);
  child = childProcess();
  mocked.spawn.mockReset().mockReturnValue(child);
});

afterAll(() => {
  fs.rmSync(mocked.root, { force: true, recursive: true });
});

describe("Cutter video worker", () => {
  it("uses the saved Codex model and publishes the rendered MP4 on success", async () => {
    editor("codex-cli", "gpt-6.2-sol");
    const { job, replyMessage } = await startAutonomousVideoJob({ prompt: "Cut this.", cardId: "card" });
    expect(mocked.spawn).toHaveBeenCalledWith("codex", expect.arrayContaining([
      "exec", "--json", "workspace-write", "--model", "gpt-6.2-sol",
    ]), expect.objectContaining({ cwd: job.workDir }));
    expect(replyMessage?.model).toBe("codex-cli/gpt-6.2-sol");
    expect(recoverInterruptedVideoJobs().videoJobs[0].status).toBe("running");

    const output = path.join(job.workDir, "final.mp4");
    fs.writeFileSync(output, Buffer.alloc(11_000));
    child.emit("close", 0);
    await vi.waitFor(() => expect(db.videoJobs[0]).toMatchObject({
      status: "completed", outputVideoPath: output, outputDurationSec: 3,
    }));
  });

  it("retries an interrupted job with the same inputs and the newly saved provider", async () => {
    editor("codex-cli", "default");
    const previous = {
      id: "old", prompt: "Original edit brief", status: "running",
      footagePaths: ["/footage/A.mov", "/footage/B.mov"],
      referencePath: "/footage/reference.mp4", cardId: "card",
      logs: [{ message: "You've hit your weekly limit." }],
    } as VideoJob;
    db.videoJobs.push(previous);
    const { job } = await retryAutonomousVideoJob(previous.id);
    expect(previous).toMatchObject({ status: "failed", error: "You've hit your weekly limit." });
    expect(job).toMatchObject({
      cardId: previous.cardId, footagePaths: previous.footagePaths,
      referencePath: previous.referencePath, prompt: previous.prompt,
    });
    expect(mocked.spawn.mock.calls[0][0]).toBe("codex");
    expect(mocked.spawn.mock.calls[0][1]).not.toContain("--model");
    await expect(retryAutonomousVideoJob(previous.id)).rejects.toThrow("newer attempt");

    child.stdout.write(JSON.stringify({ type: "turn.failed", error: { message: "Quota exceeded" } }) + "\n");
    child.emit("close", 0);
    expect(db.videoJobs[0]).toMatchObject({ status: "failed", error: "Quota exceeded" });
  });

  it("reports a Claude quota failure, then uses Codex for a revision after switching", async () => {
    editor("claude-cli", "sonnet");
    const { job } = await startAutonomousVideoJob({ prompt: "Cut this.", cardId: "card" });
    expect(mocked.spawn.mock.calls[0].slice(0, 2)).toEqual([
      "claude", expect.arrayContaining(["--model", "sonnet"]),
    ]);
    child.stdout.write(JSON.stringify({
      type: "result", session_id: "old-session", is_error: true, result: "Weekly limit",
    }) + "\n");
    child.emit("close", 0);
    expect(db.videoJobs[0]).toMatchObject({ status: "failed", error: "Weekly limit" });
    await new Promise<void>((resolve) => setImmediate(resolve));

    editor("codex-cli", "gpt-6.1-sol");
    const revision = childProcess();
    mocked.spawn.mockReturnValue(revision);
    reviseAutonomousVideoJob(job.id, "Make the captions bigger.");
    const [binary, args] = mocked.spawn.mock.calls[1];
    expect(binary).toBe("codex");
    expect(args).not.toContain("--resume");
    expect(args.at(-1)).toContain("Make the captions bigger.");
    revision.emit("close", 0);
    expect(db.videoJobs[0]).toMatchObject({ status: "failed", error: "Cutter finished without writing a video." });
  });
});
