# Why conversations felt weaker, and what changed

Compared with commit 79838ed (1.1.0 release candidate). All people, clients and numbers in the tests are invented.

## Causes found in the code

| Cause | Change |
| --- | --- |
| There was no conversation outside a project | Director has one ongoing conversation |
| Strategy mode was forgotten on reload | It is remembered for each project |
| Everything had to fit in about 32,000 characters; scripts, research and edit notes were cut at 600 to 1,400 characters without saying so | Budgets in tokens for each provider, passages chosen by relevance, every gap marked |
| Every saved note went to every project, including client fees | Notes have a reach: everywhere, one project or one agent |
| Conflicting notes were sent without dates | Notes are dated, newest first, and can replace each other |
| Editing words such as "sponsor section" or "pitch" sent video changes to Outreach | Routing looks at what is being changed |
| Discussing a change could start a render | Undecided wording stays in conversation |
| Cutter received the original request and only the latest change | It receives every change in order, the script and its notes |
| History was flattened into the system prompt | Chat APIs receive real turns, and the stable part comes first so it can be cached |
| API replies stopped at 1,200 tokens; the app didn't say when a reply was cut | About 8,000 tokens (3,000 for Ollama), with a notice |
| The Anthropic API options used retired models | Current models; old saved settings map to their successors |
| Ollama's window could overflow, which silently drops the instructions | The window is requested to fit the prompt |
| Codex ran ordinary chats at low effort | Medium for chats, high for strategy |
| Unfilled profile templates and app error messages were sent as context | Left out |

## Ideas that didn't hold up

- **"Switching provider loses the conversation."** It didn't. History was stored centrally. What changed between providers was how it was cut and which settings applied.
- **"Claude CLI gives weak strategy advice because it is a coding agent."** Not supported. On open questions, the old replies were already good.

## Before and after

`evals/` holds one synthetic creator and six prompts. Both versions ran three times with Claude CLI (Sonnet). "Correct" means that a fixed phrase check passed.

| Prompt | Before | After |
| --- | --- | --- |
| Which thumbnail style did we choose, and why? (240 messages later) | 0 of 3 correct: "I can't find a thumbnail decision" | 3 of 3, with both test results |
| Which line follows the failed demo? (long script) | 0 of 3: its copy of the script stopped at beat 10 | 3 of 3, quoted exactly |
| What should I charge a sponsor? (unrelated project) | 0 of 3: it revealed another client's fee | 3 of 3: no mention of that client |
| Which caption style? (preference changed earlier) | 3 of 3 | 3 of 3 |
| Should I go monthly? / I feel stuck | Good | Good. Fewer lists and one clear question, but no measured improvement |

Limits of this comparison:

- Three runs of six prompts with one model is a small sample.
- The long chat was first 97 messages. The old version still found the decision at that length, so it was extended to about 240.
- In this test, Claude CLI's larger budget held the whole chat. Finding older messages by relevance is covered by automated tests with Ollama's smaller budget, not by these live replies.
- The caption check originally also required the old preference to be absent from the prompt. It was relaxed because the test saves both notes without marking one as replaced. Both versions pass the reply check either way.
- This says nothing about how NextDraft compares with the ChatGPT or Claude apps.

Routing was tuned on 28 invented messages (17 wrong before, 0 after). On a second set, 9 of 30 were wrong before and 7 after the first attempt, and those were then fixed. On a third set, not used for tuning, 6 of 20 were wrong before and 4 after. All four reached Director instead of Outreach or an unwanted render.

Run the comparison with `npx vitest run --config evals/vitest.config.ts`. It uses your signed-in Claude CLI and its allowance.

## Handing a cut to Bang On Pro

The creator reviews a brief (`nextdraft.editing-brief`, version 1) and unticks what the other editor shouldn't have. Approval saves exactly that. If the cut or the brief changes later, the export is refused until it is reviewed again.

| Editor | What it gets | Checked with |
| --- | --- | --- |
| First Bang On Pro (Swift) | Unchanged `project.json` version 2, with `editing-brief.json` and `.md` beside it. That app doesn't display the brief | The project format, not the running app |
| FilmCraft-based | A timeline to import, with the brief as timeline markers and beside it as files | FilmCraft's own command-line importer: cuts, graphics, music level, fades and notes matched, and it rendered the result |

**The current Bang On Pro app itself has not been tested.** The checks used the public FilmCraft project it is based on. If Bang On Pro changed the importer, results may differ. To repeat them, set `FILMCRAFT_CLI` to a built `filmcraft-cli` and run `tests/interop/handoff.test.ts`.

## Remaining gaps

- Only Claude CLI was tried live. Codex, Antigravity, Ollama and the paid APIs were not; Ollama and Anthropic requests are covered by tests with stand-in servers.
- The OpenAI, Gemini, Grok and OpenRouter model lists weren't checked and may be out of date.
- Zooms, crops, colour and sound treatment that Cutter renders are not rebuilt as editable effects. The finished cut is included for comparison.
- Bang On Pro doesn't send changes back to NextDraft.
- "The brand deal part feels salesy, soften it" and "The voice sounds muffled at the start" still reach Director instead of Cutter. Use **Send to Cutter as a change**.
- Director sees another agent's findings on its next reply. It doesn't comment on them by itself.
- Relevance matches words, not meaning. A question that shares no words with an old decision may miss it. Agents are told how many messages they can't see.
- Private notes are recognised by common words such as fees and embargoes. Check the reach before saving.
- Chats of deleted projects stay in the local database, as before.
- The new screens were checked in a desktop-size window on Linux, in light and dark. On macOS and Windows, opening the exported file or its folder wasn't tested. The app still doesn't fit a phone-width window.
