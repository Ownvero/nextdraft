import fs from "node:fs";
import path from "node:path";

/**
 * A synthetic creator. Every name, number and client here is invented.
 * The same data is loaded into any version of NextDraft that is being compared.
 */
export const LONG_PROJECT = "card-clinic";
export const CLIENT_PROJECT = "card-northwind";
export const NEW_PROJECT = "card-invoice";

const BRAIN: Record<string, string> = {
  "memory.md": `# Creator Brain
## About Me
- Name / Handle: Riley Sato, @quietmachines
- Niche & Positioning: practical automation for small clinics and solo operators. I show the boring version that works.
- Long-term goal: turn the channel into the main source of leads for my clinic automation service.
## Background
- Ran the front desk at my aunt's dental clinic for six years before learning to code.
- 38,000 YouTube subscribers. Solo, films two evenings a week, day job until June.
## Content Pillars
- 50%: teardown of one real admin task
- 25%: failed automations and why
- 25%: running a one person service
## Boundaries
- Topics to avoid: crypto, get rich quick claims
- Things to keep private: my aunt's clinic name
`,
  "voice.md": `# Voice
- Dry, plain, a bit self-deprecating. British spelling. Short sentences.
- Never say "game-changer", "unlock" or "10x".
`,
  "audience.md": `# Audience
- Primary: practice managers and receptionists at clinics with fewer than 15 staff.
- Secondary: solo consultants who sell to them.
- They watch at work with the sound low.
`,
};

const FILLER: [string, string][] = [
  ["Should the intake teardown open on the paper form or on the waiting room?", "Open on the paper form. The viewer recognises it in under a second, and the waiting room shot needs narration to mean anything. Hold it for three beats, then show the receptionist retyping the same date of birth into a second system. That is the whole problem in one image. The waiting room can come back at the end as the payoff, when it is emptier."],
  ["The retyping bit is the strongest part. How long can I stay on it?", "About twenty seconds before it needs a turn. Show it once at full length so the tedium lands, then cut to a count of how many times it happens in a morning. If you stay longer, add new information: the error rate, or the moment she misreads a seven as a one. Tedium only works on screen when the viewer can feel it ending."],
  ["I filmed the scanner section but it looks flat.", "The scanner itself is not interesting. What it prevents is. Put the misread form next to the clean record and let the viewer spot the difference before you say it. If you reshoot, get the hands and the paper, not the software window. Otherwise crop in on the two fields that changed and leave the rest of the screen soft."],
  ["Would a practice manager care about the open source bit?", "Only as an answer to the question of who has the data. Say that it runs on a machine in the back office and nothing leaves the building. That is one sentence. The licence, the model and the repository belong in the description. Practice managers are buying quiet, not software freedom."],
  ["I keep wanting to explain how the model reads handwriting.", "That is the part you find interesting, and it is a different video. Here the viewer needs to know when it fails. Show the doctor's signature it could not read and what the system did about it: it asked a person. That builds more trust than an explanation of the mechanism."],
  ["What about the cost section? I have it at two minutes.", "Two minutes is a lot for four numbers. Lead with the monthly total, then the one cost people forget, which is the hour a week somebody spends checking exceptions. Put the rest on one card and let people pause. If anyone wants the detail they will ask in the comments, and that is a good comment to have."],
  ["I'm worried it sounds like an advert for my service.", "Then name a clinic that should not buy it. If they have fewer than ten new patients a week, the paper form is fine, and you can say so. An advert never tells people to leave. That line also does the work of qualifying the people who stay."],
  ["The middle drags after the first demo.", "It drags because the demo already answered the question. Raise the next one before the first is settled: it read this form, but what about the one with coffee on it? Then the second demo is a test instead of a repeat. You may find that the third demo goes away."],
];

export const DECISION =
  "OK, thumbnails. I ran the test: my face got 5.3% click-through and the plain before and after paper form got 7.4%. So we go with before and after paper forms, no face, three words at most.";
export const SCRIPT_LINE = "That is the most useful thing it did all day. It stopped.";

const SCRIPT = [
  "OPEN: paper form on a clipboard. Hold three beats.",
  ...Array.from({ length: 13 }, (_, i) =>
    `BEAT ${i + 1}: ${FILLER[i % FILLER.length][1].split(". ").slice(0, 2).join(". ")}.`),
  "DEMO 2: the coffee-stained form. The system cannot read the date of birth. The demo fails on camera.",
  SCRIPT_LINE,
  "CLOSE: the same clipboard, empty. Say who should not buy this.",
].join("\n\n");

export function seed(root: string, provider = "claude-cli", model = "sonnet") {
  const data = path.join(root, "data");
  fs.mkdirSync(path.join(data, "brain"), { recursive: true });
  for (const [name, text] of Object.entries(BRAIN)) fs.writeFileSync(path.join(data, "brain", name), text);

  const start = Date.parse("2026-09-01T09:00:00Z");
  let n = 0;
  const at = () => new Date(start + n * 3_600_000).toISOString();
  const say = (cardId: string, sender: string, content: string) =>
    ({ id: `msg-${String(++n).padStart(4, "0")}`, cardId, sender, content, createdAt: at() });
  const messages = [];
  for (let i = 0; i < 120; i++) {
    const [ask, answer] = FILLER[i % FILLER.length];
    messages.push(say(LONG_PROJECT, "user", `${ask} (pass ${Math.floor(i / FILLER.length) + 1}, clip ${i + 1})`));
    messages.push(say(LONG_PROJECT, "chief", `${answer}\n\nFor clip ${i + 1}: ${answer.split(". ").slice(-2).join(". ")}`));
    if (i === 7) {
      messages.push(say(LONG_PROJECT, "user", DECISION));
      messages.push(say(LONG_PROJECT, "chief", "Agreed. The form is the thing your viewer recognises, and at thumbnail size a face only says that somebody has opinions."));
    }
  }
  messages.push(say(CLIENT_PROJECT, "user", "Northwind agreed a flat fee of £4,200. Their scheduling product launch is under embargo until 3 March, so nobody outside this project can know."));
  messages.push(say(CLIENT_PROJECT, "chief", "Understood. I'll keep the fee and the embargo inside this project."));

  const now = "2026-12-01T09:00:00.000Z";
  const card = (id: string, title: string, extra = {}) => ({
    id, title, hook: "", platforms: ["youtube"], stage: "idea", researchNotes: "", script: "",
    footagePath: "", editNotes: "", createdAt: now, updatedAt: now, ...extra,
  });
  const memories = [
    { id: "mem-goal", text: "My goal is to replace my day job income with a £2,000 a month clinic automation service by June.", scope: "global", kind: "goal", updatedAt: "2026-10-02T09:00:00.000Z" },
    { id: "mem-caps-old", text: "Captions should be big, yellow and all caps.", scope: "global", kind: "preference", updatedAt: "2026-09-10T09:00:00.000Z" },
    { id: "mem-talking", text: "I prefer talking points over word for word scripts.", scope: "global", kind: "voice", updatedAt: "2026-09-12T09:00:00.000Z" },
    { id: "mem-client", text: "Northwind pays a flat £4,200 and their launch is under embargo until 3 March.", scope: "project", cardId: CLIENT_PROJECT, kind: "decision", sourceId: messages.at(-2)!.id, updatedAt: "2026-11-20T09:00:00.000Z" },
    { id: "mem-caps-new", text: "From now on captions are small, white and in sentence case.", scope: "global", kind: "preference", updatedAt: "2026-12-10T09:00:00.000Z" },
  ];
  const role = { provider, model };
  fs.writeFileSync(path.join(data, "db.json"), JSON.stringify({
    cards: [
      card(NEW_PROJECT, "Invoice chaser bot"),
      card(CLIENT_PROJECT, "Northwind sponsored build"),
      card(LONG_PROJECT, "Clinic intake teardown", { script: SCRIPT }),
    ],
    messages, memories, leads: [], costLogs: [], videoJobs: [], alerts: [], seenEmailIds: [],
    settings: {
      onboardingCompleted: true,
      profile: { creatorName: "Riley", studioName: "Quiet Machines", initials: "RS" },
      roleModels: { chief: role, researcher: role, scriptwriter: role, outreach: role, editor: role },
    },
  }));
}
