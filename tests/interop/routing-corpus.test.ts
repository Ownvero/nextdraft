import { describe, expect, it } from "vitest";
import { routeProjectChat } from "@/lib/chat-routing";

const route = (prompt: string, hasProjectVideo: boolean) => {
  const r = routeProjectChat({ prompt, hasProjectVideo });
  return r.action === "chat" ? r.role : r.action;
};

const WITH_A_CUT = {
  revise: [
    "Find the sponsor mention and trim it",
    "Review the brand deal section, it drags. Tighten it.",
    "Pitch the voiceover up slightly",
    "Check the sponsor logo is on screen longer and remove the jump cut",
    "Search for the sponsorship bit and cut it down",
    "Draft a tighter pitch section for the intro",
    "Reply to the sponsor bit with a quick zoom on the product",
    "The sponsor read goes on too long, tighten it up",
    "Swap the brand partnership clip for the one with the dashboard",
    "Look for the bit where I say sponsor twice and delete one",
    "cut the ad read",
    "Follow up on the sponsor clip by adding a caption with the price",
    "Make the music quieter under the sponsor section",
    "I think the captions are too small",
    "I'm thinking of making the captions white, can you change them",
    "My sponsor hated the intro, please shorten it",
    "Add my sponsor's logo in the corner at 1:20",
    "Drop the second demo",
    "Remove the pause after the sponsor line and export again",
    "Trim the intro to 5 seconds",
  ],
  chief: [
    "I'm wondering if the intro is too long",
    "Let's discuss the ending before you change anything",
    "I'm not sure the captions fit my brand, let's talk it through",
    "Don't edit yet. The intro feels like it could be shorter",
    "What if we made the opening more personal?",
    "Honestly I'm torn about the ending",
    "Can we talk about the pacing first?",
    "Hold off on rendering, what would you change about the intro?",
    "Is the sponsor segment too long?",
    "I keep going back and forth on whether to show my face",
  ],
  outreach: [
    "Draft a sponsorship pitch for Sony.",
    "Write an outreach email to Notion about this video",
    "Reply to the sponsor's email and say yes",
  ],
};
const WITHOUT_A_CUT = {
  chief: [
    "Pitch me three video ideas about solo founders",
    "Pitch in with your honest opinion on my channel",
    "I don't think hooks matter as much as trust for my audience",
    "My biggest worry is that every script sounds the same",
    "Everyone is chasing trends and I want to do the opposite",
    "Brainstorm video ideas with me",
    "I keep comparing myself to competitors and it is killing my motivation",
    "Sponsorships are drying up and I'm nervous",
    "My hook rate dropped last month",
    "We should stop doing trends",
    "Trends don't fit my audience",
    "Hooks are overrated",
    "Should I take the brand deal?",
  ],
  editor: ["Find the sponsor mention and trim it"],
  scriptwriter: ["Write a 45 second script about pricing", "Give me five hooks for this video", "Write captions for this reel"],
  researcher: ["Research competitors in the AI automation niche", "trending AI tools this week", "competitor analysis for Notion creators"],
  outreach: ["Draft a sponsorship pitch for Sony.", "Check my inbox for brand deals", "Pitch my channel to Sony", "pitch sony on a camera series", "Find sponsors for my productivity channel"],
};

describe("chat routing", () => {
  for (const [hasCut, corpus] of [[true, WITH_A_CUT], [false, WITHOUT_A_CUT]] as const) {
    for (const [want, prompts] of Object.entries(corpus)) {
      it.each(prompts)(`${hasCut ? "with a cut" : "without a cut"} → ${want}: %s`, (prompt) => {
        expect(route(prompt, hasCut)).toBe(want);
      });
    }
  }

  it("never sends feedback on a video to Outreach, whatever the sponsor vocabulary", () => {
    const verbs = ["Find", "Check", "Review", "Search for", "Look for", "Reply to", "Follow up on"];
    const parts = ["sponsor clip", "sponsorship segment", "brand deal section", "sponsor mention"];
    for (const hasCut of [true, false]) {
      for (const verb of verbs) for (const part of parts) {
        expect(route(`${verb} the ${part} and make it shorter`, hasCut)).not.toBe("outreach");
      }
    }
  });

  it("keeps the general conversation with Director, and only an address reaches another agent", () => {
    const general = (prompt: string) => routeProjectChat({ prompt, hasProjectVideo: false, general: true, strategyMode: true });
    expect(general("Write a script about pricing")).toEqual({ action: "chat", role: "chief" });
    expect(general("Edit my video")).toEqual({ action: "chat", role: "chief" });
    expect(general("@cutter trim the intro")).toEqual({ action: "chat", role: "chief" });
    expect(general("@scout who else covers clinics?")).toEqual({ action: "chat", role: "researcher" });
  });
});
