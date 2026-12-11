import { describe, expect, it } from "vitest";
import { rebaseSettings, settingsPatch } from "@/lib/settings-patch";
import type { SettingsConfig } from "@/lib/types";

const settings = (youtube = "") => ({
  onboardingCompleted: true,
  profile: { creatorName: "A", studioName: "S", initials: "A" },
  apiKeys: { openai: "", grok: "" },
  dailyBudgetUsd: 2,
  roleModels: { chief: { provider: "codex-cli", model: "default" }, editor: { provider: "claude-cli", model: "opus" } },
  proactive: { enabled: false, gmailAddress: "" },
  plugins: {
    youtube: { connected: Boolean(youtube), handle: youtube, channelUrl: "" },
    instagram: { connected: false, handle: "" },
    tiktok: { connected: false, handle: "" },
  },
}) as unknown as SettingsConfig;

describe("settings saves", () => {
  it("a model change from an older copy doesn't disconnect YouTube", () => {
    const opened = settings();
    const edited = structuredClone(opened);
    edited.roleModels.editor = { provider: "claude-cli", model: "sonnet" };
    expect(settingsPatch(opened, edited)).toEqual({
      roleModels: { editor: { provider: "claude-cli", model: "sonnet" } },
    });
  });

  it("sends a plugin's changed fields only, including a cleared one", () => {
    const before = settings("@me");
    const after = structuredClone(before);
    after.plugins.youtube.handle = "";
    after.plugins.youtube.connected = false;
    expect(settingsPatch(before, after)).toEqual({ plugins: { youtube: { connected: false, handle: "" } } });
    expect(settingsPatch(before, before)).toEqual({});
  });

  it("keeps unsaved edits while picking up a connection made elsewhere", () => {
    const opened = settings();
    const draft = structuredClone(opened);
    draft.dailyBudgetUsd = 5;
    draft.plugins.instagram.handle = "@typing";
    const merged = rebaseSettings(opened, draft, settings("@me"));
    expect(merged.plugins.youtube.handle).toBe("@me");
    expect(merged.plugins.instagram.handle).toBe("@typing");
    expect(merged.dailyBudgetUsd).toBe(5);
  });
});
