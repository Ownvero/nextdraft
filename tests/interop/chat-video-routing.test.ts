import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { routeProjectChat } from "@/lib/chat-routing";
import type { VideoJob } from "@/lib/types";

const mocks = vi.hoisted(() => ({
  runAgentTurn: vi.fn(),
  recoverInterruptedVideoJobs: vi.fn(),
  retryAutonomousVideoJob: vi.fn(),
  reviseAutonomousVideoJob: vi.fn(),
  startAutonomousVideoJob: vi.fn(),
  VideoJobBusyError: class extends Error {},
}));

vi.mock("@/lib/agents", () => ({ runAgentTurn: mocks.runAgentTurn }));
vi.mock("@/lib/video-jobs", () => mocks);
vi.mock("@/lib/store", () => ({ readDb: vi.fn(), writeDb: vi.fn() }));

import { POST } from "@/app/api/chat/route";

const revision = "For the changes, you’ve cut too much out of the intro. Show the Publisher and bring back the notification for a brand partnership. Move the setup to the end and fix my mistake around five minutes and four seconds.";

function chat(prompt: string, cardId = "tutorial") {
  return POST(new NextRequest("http://localhost/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, cardId, role: "chief" }),
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.recoverInterruptedVideoJobs.mockReturnValue({
    videoJobs: [
      { id: "other-job", cardId: "another-project", status: "completed" },
      { id: "tutorial-job", cardId: "tutorial", status: "completed" },
    ] satisfies Partial<VideoJob>[],
  });
  mocks.runAgentTurn.mockImplementation((_prompt, role) => ({ routedTo: role }));
  mocks.reviseAutonomousVideoJob.mockReturnValue({ id: "tutorial-job", version: 2 });
});

describe("Director chat video review", () => {
  it("hands the complete feedback to Cutter for the current project's revision", async () => {
    const response = await chat(revision);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      routedTo: "editor", videoJob: { id: "tutorial-job", version: 2 },
    });
    expect(mocks.reviseAutonomousVideoJob).toHaveBeenCalledExactlyOnceWith(
      "tutorial-job", revision, expect.objectContaining({
        postToChat: true, handoffFromDirector: true,
      }),
    );
    expect(mocks.runAgentTurn).not.toHaveBeenCalled();
    expect(mocks.startAutonomousVideoJob).not.toHaveBeenCalled();
  });

  it("rejects concurrent revisions without falling through to another agent", async () => {
    mocks.reviseAutonomousVideoJob.mockImplementation(() => {
      throw new mocks.VideoJobBusyError("Cutter is still rendering.");
    });
    const response = await chat(revision);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "Cutter is still rendering." });
    expect(mocks.runAgentTurn).not.toHaveBeenCalled();
  });

  it("keeps a question about the partnership clip with Director without starting a render", async () => {
    const prompt = "Did you include the brand deal notification in the video?";
    const response = await chat(prompt);
    expect(await response.json()).toEqual({ routedTo: "chief" });
    expect(mocks.runAgentTurn).toHaveBeenCalledExactlyOnceWith(prompt, "chief", "tutorial");
    expect(mocks.reviseAutonomousVideoJob).not.toHaveBeenCalled();
  });

  it("still routes a direct sponsorship task to Outreach", async () => {
    const prompt = "Draft a sponsorship pitch for Sony.";
    const response = await chat(prompt);
    expect(await response.json()).toEqual({ routedTo: "outreach" });
    expect(mocks.runAgentTurn).toHaveBeenCalledExactlyOnceWith(prompt, "outreach", "tutorial");
    expect(mocks.reviseAutonomousVideoJob).not.toHaveBeenCalled();
  });

  it("never revises another project's job when the current project has no cut", async () => {
    const response = await chat(revision, "no-video");
    expect(response.status).toBe(200);
    expect(mocks.reviseAutonomousVideoJob).not.toHaveBeenCalled();
    expect(mocks.runAgentTurn.mock.calls[0][1]).not.toBe("outreach");
  });

  it.each([
    "Make it punchier.",
    "Can you cut the first bit and move the setup to the end?",
    "Less of me, more of the software.",
    "The pacing feels too rushed.",
    "At 5:04, remove the stumble.",
    "Find the bit where I showed the brand deal and put it back.",
    "Add the @outreach notification back in the intro.",
    "The intro is too long, can you trim it?",
  ])("treats natural feedback as a revision (%s)", (prompt) => {
    expect(routeProjectChat({ prompt, hasProjectVideo: true })).toEqual({
      action: "revise", role: "editor",
    });
  });
});
