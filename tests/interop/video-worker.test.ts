import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { promisify } from "node:util";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DatabaseState, RoleModelConfig, VideoJob } from "@/lib/types";

const mocked = vi.hoisted(() => ({
  spawn: vi.fn(),
  cliVersion: vi.fn(),
  verify: vi.fn(),
  readDb: vi.fn<() => DatabaseState>(),
  makeId: vi.fn<(prefix: string) => string>(),
  root: "",
}));

vi.mock("node:child_process", async (importOriginal) => ({
  ...await importOriginal<typeof import("node:child_process")>(),
  spawn: mocked.spawn,
  execFile: Object.assign(vi.fn(), { [promisify.custom]: mocked.cliVersion }),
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
  return { MEDIA_ROOT: mocked.root };
});
vi.mock("@/lib/render-integrity", () => ({ verifyRenderedVideo: mocked.verify }));

import {
  cancelAutonomousVideoJob,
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
  mocked.cliVersion.mockReset().mockResolvedValue({ stdout: "2.1.341 (Claude Code)" });
  mocked.spawn.mockReset().mockReturnValue(child);
  mocked.verify.mockReset().mockImplementation(async (file: string) => {
    if (!fs.existsSync(file)) throw new Error("Cutter finished without writing a video.");
    return 3;
  });
});

afterAll(() => {
  fs.rmSync(mocked.root, { force: true, recursive: true });
});

// Cutter is switched off on native Windows (no CLI sandbox); see the gate test below.
describe.skipIf(process.platform === "win32")("Cutter video worker", () => {
  it("uses the saved Codex model and publishes the rendered MP4 on success", async () => {
    editor("codex-cli", "gpt-6.2-sol");
    const { job, replyMessage } = await startAutonomousVideoJob({ prompt: "Cut this.", cardId: "card" });
    expect(mocked.spawn).toHaveBeenCalledWith("codex", expect.arrayContaining([
      "exec", "--json", "--strict-config", "--ignore-user-config", "--model", "gpt-6.2-sol",
    ]), expect.objectContaining({ cwd: job.workDir }));
    const callArgs = mocked.spawn.mock.calls[0][1] as string[];
    expect(job.exportResolution).toBe("4k");
    expect(callArgs.at(-1)).toContain("Required final resolution: 4K");
    expect(callArgs.at(-1)).toContain("3840x2160");
    expect(callArgs).toContain('default_permissions="cutter"');
    expect(callArgs).toContain('approval_policy="never"');
    expect(callArgs).toContain('permissions.cutter.network.enabled=false');
    const filesystem = callArgs.find((arg) => arg.startsWith("permissions.cutter.filesystem="));
    expect(filesystem).toContain(`${JSON.stringify(job.workDir)}="write"`);
    if (process.platform === "darwin") {
      expect(filesystem).toContain('"/opt/homebrew/Cellar"="read"');
      expect(filesystem).toContain('"/opt/homebrew/opt"="read"');
    }
    expect(replyMessage?.model).toBe("codex-cli/gpt-6.2-sol");
    expect(recoverInterruptedVideoJobs().videoJobs[0].status).toBe("running");

    const output = path.join(job.workDir, "final.mp4");
    fs.writeFileSync(output, Buffer.alloc(11_000));
    child.emit("close", 0);
    await vi.waitFor(() => expect(db.videoJobs[0]).toMatchObject({
      status: "completed", outputVideoPath: output, outputDurationSec: 3, outputVersion: 1,
    }));
  });

  it("gives each revision every earlier request, the script and only the notes Cutter may use", async () => {
    editor("codex-cli", "default");
    const at = "2026-12-01T00:00:00Z";
    db.cards = [{ id: "card", title: "Clinic", script: "OPEN on the paper form.", strategyBrief: { text: "Show the tedium.", createdAt: at } }] as never;
    db.memories = [
      { id: "a", text: "White captions, sentence case", scope: "global", updatedAt: at },
      { id: "b", text: "Hold the last shot", scope: "agent", agent: "editor", updatedAt: at },
      { id: "c", text: "Another client pays £900", scope: "project", cardId: "elsewhere", updatedAt: at },
      { id: "d", text: "Yellow captions", replacedBy: "a", updatedAt: at },
    ];
    const finish = async (status: "completed" | "failed") => {
      const { version } = db.videoJobs[0];
      const workDir = mocked.spawn.mock.calls.at(-1)![2].cwd as string;
      if (status === "completed") fs.writeFileSync(path.join(workDir, version === 1 ? "final.mp4" : `final_v${version}.mp4`), Buffer.alloc(11_000));
      child.emit("close", status === "completed" ? 0 : 1);
      await vi.waitFor(() => expect(db.videoJobs[0].status).toBe(status));
      child = childProcess();
      mocked.spawn.mockReturnValue(child);
    };
    const lastPrompt = () => JSON.stringify(mocked.spawn.mock.calls.at(-1)?.[1]);

    const { job } = await startAutonomousVideoJob({ prompt: "Cut the teardown.", cardId: "card" });
    await vi.waitFor(() => expect(mocked.spawn).toHaveBeenCalledTimes(1));
    for (const text of ["White captions", "Hold the last shot", "Show the tedium", "paper form"]) expect(lastPrompt()).toContain(text);
    expect(lastPrompt()).not.toMatch(/£900|Yellow/);
    await finish("completed");
    reviseAutonomousVideoJob(job.id, "Remove the pause at 0:12");
    await vi.waitFor(() => expect(mocked.spawn).toHaveBeenCalledTimes(2));
    await finish("completed");
    reviseAutonomousVideoJob(job.id, "Lower the music");
    await vi.waitFor(() => expect(mocked.spawn).toHaveBeenCalledTimes(3));
    for (const text of ["Cut the teardown", "Remove the pause at 0:12", "Lower the music"]) expect(lastPrompt()).toContain(text);
    await finish("failed");
    // Trying the same change again is not a new request.
    await retryAutonomousVideoJob(job.id);
    await vi.waitFor(() => expect(mocked.spawn).toHaveBeenCalledTimes(4));
    expect(lastPrompt()).toContain("Remove the pause at 0:12");
    expect(db.videoJobs[0].revisions?.map((r) => r.request)).toEqual(["Remove the pause at 0:12", "Lower the music"]);
  });

  it("retains an explicit output resolution when retrying and accepts a new one for revisions", async () => {
    editor("codex-cli", "default");
    const { job } = await startAutonomousVideoJob({ prompt: "Film shot in 720p. Export in 1080p.", cardId: "card" });
    expect(job.exportResolution).toBe("1080p");
    child.emit("close", 1);
    await vi.waitFor(() => expect(db.videoJobs[0].status).toBe("failed"));

    const retryChild = childProcess();
    mocked.spawn.mockReturnValue(retryChild);
    const { job: retry } = await retryAutonomousVideoJob(job.id);
    expect(retry.exportResolution).toBe("1080p");
    expect(mocked.spawn.mock.calls.at(-1)?.[1].at(-1)).toContain("1920x1080");
    retryChild.emit("close", 1);
    await vi.waitFor(() => expect(db.videoJobs[0].status).toBe("failed"));

    const revised = reviseAutonomousVideoJob(retry.id, "Render the final in 3840 × 2160.");
    expect(revised.exportResolution).toBe("4k");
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
    await vi.waitFor(() => expect(mocked.spawn).toHaveBeenCalledTimes(1));
    expect(mocked.spawn.mock.calls[0].slice(0, 2)).toEqual([
      "claude", expect.arrayContaining(["--model", "sonnet"]),
    ]);
    const claudeArgs = mocked.spawn.mock.calls[0][1] as string[];
    const settings = JSON.parse(claudeArgs[claudeArgs.indexOf("--settings") + 1]);
    expect(settings).toMatchObject({
      disableAllHooks: true,
      permissions: { blockWritesOutsideWorkingDirectories: true },
      sandbox: { enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false },
    });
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
    await vi.waitFor(() => expect(db.videoJobs[0]).toMatchObject({
      status: "failed", error: "Cutter finished without writing a video.",
    }));
  });

  it("refuses to run Claude Code without the required permission controls", async () => {
    editor("claude-cli", "sonnet");
    mocked.cliVersion.mockResolvedValue({ stdout: "2.1.313 (Claude Code)" });
    await startAutonomousVideoJob({ prompt: "Cut this.", cardId: "card" });
    await vi.waitFor(() => expect(db.videoJobs[0]).toMatchObject({
      status: "failed", error: expect.stringContaining("2.1.314 or newer"),
    }));
    expect(mocked.spawn).not.toHaveBeenCalled();
  });

  it("keeps the last successful version and manifest when the revision fails verification", async () => {
    editor("codex-cli", "default");
    const { job } = await startAutonomousVideoJob({ prompt: "Cut this.", cardId: "card" });
    const previousOutput = path.join(job.workDir, "final.mp4");
    fs.writeFileSync(previousOutput, "first successful output");
    fs.mkdirSync(path.join(job.workDir, "work"));
    const previousManifest = path.join(job.workDir, "work", "edit_manifest.json");
    fs.writeFileSync(previousManifest, "{}");
    child.emit("close", 0);
    await vi.waitFor(() => expect(db.videoJobs[0].status).toBe("completed"));

    const revision = childProcess();
    mocked.spawn.mockReturnValue(revision);
    reviseAutonomousVideoJob(job.id, "Make the captions bigger.", { expectedCardId: "card" });
    const cwd = mocked.spawn.mock.calls[1][2].cwd as string;
    expect(cwd).not.toBe(job.workDir);
    const oldLookingRender = path.join(cwd, "preview.mp4");
    fs.writeFileSync(oldLookingRender, "unrelated local media");
    revision.emit("close", 0);
    await vi.waitFor(() => expect(db.videoJobs[0]).toMatchObject({
      status: "failed", workDir: job.workDir, outputVideoPath: previousOutput, outputVersion: 1,
    }));
    expect(fs.readFileSync(previousOutput, "utf8")).toBe("first successful output");
    expect(fs.readFileSync(previousManifest, "utf8")).toBe("{}");
    expect(mocked.verify.mock.calls[1][0]).toBe(path.join(cwd, "final_v2.mp4"));

    const retry = childProcess();
    mocked.spawn.mockReturnValue(retry);
    const { job: restarted } = await retryAutonomousVideoJob(job.id, "card");
    expect(restarted).toMatchObject({ id: job.id, version: 3, outputVersion: 1, outputVideoPath: previousOutput });
    cancelAutonomousVideoJob(job.id);
    retry.emit("close", 1);
  });

  it("keeps a canceled verification canceled even when the decoder reports success", async () => {
    editor("codex-cli", "default");
    const { job } = await startAutonomousVideoJob({ prompt: "Cut this.", cardId: "card" });
    let finish!: (duration: number) => void;
    mocked.verify.mockReturnValue(new Promise<number>((resolve) => { finish = resolve; }));
    child.emit("close", 0);
    const verificationSignal = mocked.verify.mock.calls[0][3] as AbortSignal;
    expect(recoverInterruptedVideoJobs().videoJobs[0].status).toBe("running");
    expect(cancelAutonomousVideoJob(job.id)).toBe(true);
    expect(verificationSignal.aborted).toBe(true);
    finish(3);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(db.videoJobs[0].status).toBe("canceled");
    expect(db.videoJobs[0].outputVideoPath).toBeUndefined();
  });

  it("terminates the worker process group after the edit timeout", async () => {
    if (process.platform === "win32") return;
    editor("codex-cli", "default");
    const kill = vi.spyOn(process, "kill").mockReturnValue(true);
    Object.assign(child, { pid: 12345 });
    vi.useFakeTimers();
    try {
      await startAutonomousVideoJob({ prompt: "Cut this.", cardId: "card" });
      expect(mocked.spawn.mock.calls[0][2].detached).toBe(true);
      vi.advanceTimersByTime(45 * 60_000);
      expect(db.videoJobs[0]).toMatchObject({ status: "failed", error: "Cutter exceeded 45 minutes." });
      expect(kill).toHaveBeenCalledWith(-12345, "SIGTERM");
      vi.advanceTimersByTime(5000);
      expect(kill).toHaveBeenCalledWith(-12345, "SIGKILL");
      child.emit("close", null);
    } finally {
      vi.useRealTimers();
      kill.mockRestore();
    }
  });

  it("refuses cross-project retries and revisions before changing any job", async () => {
    editor("codex-cli", "default");
    db.videoJobs.push({ id: "job", cardId: "project-a", status: "failed" } as VideoJob);
    expect(() => reviseAutonomousVideoJob("job", "Change the cut.", { expectedCardId: "project-b" }))
      .toThrow("Video job not found.");
    await expect(retryAutonomousVideoJob("job", "project-b")).rejects.toThrow("Video job not found.");
    expect(mocked.spawn).not.toHaveBeenCalled();
  });
});

describe.runIf(process.platform === "win32")("Cutter on native Windows", () => {
  it("refuses to start instead of running the agent unsandboxed", async () => {
    await expect(startAutonomousVideoJob({ prompt: "Cut this.", cardId: "card" })).rejects.toThrow(/WSL2/);
    expect(mocked.spawn).not.toHaveBeenCalled();
  });
});
