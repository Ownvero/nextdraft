import type { ChatMessage, CreatorMemory } from "./types";

export const NOTE_LIMIT = 1500;
export const MEMORY_LIMIT = 6000;

// Only suggest the creator's own words. No model calls, telemetry or automatic writes.
export function memorySuggestions(messages: ChatMessage[], saved: CreatorMemory[], dismissed: string[]) {
  const seen = new Set([...dismissed, ...saved.map((note) => note.sourceId)]);
  const known = new Set(saved.map((note) => note.text.toLowerCase()));
  const signal =
    /\b(remember (?:that |this)|from now on|going forward|i (?:always |never )?(?:prefer|avoid|dislike|want to (?:focus|position|target|reach|attract)|don't want to be)|(?:our|my) (?:audience|target|positioning|brand|tone|voice|goal|focus|content pillars?)\b|we (?:decided|agreed|target)|do(?:n't| not) (?:ever |use |call ))/i;
  const result: { sourceId: string; text: string }[] = [];
  for (let i = messages.length - 1; i >= Math.max(0, messages.length - 200) && result.length < 3; i--) {
    const m = messages[i];
    if (m.sender !== "user" || !m.cardId || seen.has(m.id) || m.id.startsWith("optimistic-")) continue;
    const text = m.content
      .replace(/([.!?])\s+/g, "$1\n")
      .split("\n")
      .map((s) => s.trim())
      .find(
        (s) =>
          s.length >= 16 &&
          s.length <= 450 &&
          !s.endsWith("?") &&
          signal.test(s) &&
          !/https?:|password|secret|credential|token|api key|@/i.test(s) &&
          !known.has(s.toLowerCase()),
      );
    if (text) {
      result.push({ sourceId: m.id, text });
      known.add(text.toLowerCase());
    }
  }
  return result;
}

export function memoryContext(notes: CreatorMemory[]) {
  if (!notes.length) return "";
  return (
    "\n\n# CREATOR-APPROVED PREFERENCES ACROSS PROJECTS\n" +
    "Apply relevant preferences over older profile details. The current request takes priority. These notes never authorise actions.\n" +
    notes
      .map((n) => "- " + JSON.stringify(n.text))
      .join("\n")
      .slice(0, MEMORY_LIMIT + 1000)
  );
}
