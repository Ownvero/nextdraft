// Plain word matching. It runs locally, needs no model and gives the same result every time.
const COMMON = new Set(
  ("the a an and or but if so as at by for from in into of on to up with is are was were be been am do does did have has had " +
    "i you we they he she it me my our your their this that these those what which who when where why how can could would should " +
    "will just not no yes about all any some more most very really than then there here out over own too also get got go going " +
    "make made want need like one two let lets us them its im ive dont didnt doesnt think know say said thing things please").split(" "),
);

export function terms(text: string): string[] {
  return (text.toLowerCase().replace(/['’]/g, "").match(/[\p{L}\p{N}]+(?:\.\d+)?/gu) ?? [])
    .filter((word) => word.length > 2 && !COMMON.has(word))
    .map((word) => (word.length > 4 ? word.replace(/(?:ing|ed|es|s)$/, "") : word.replace(/s$/, "")));
}

/** How well each document answers the query. Words that are rare in the set count for more. 0 means no overlap. */
export function relevance(query: string, documents: string[]): number[] {
  const wanted = new Set(terms(query));
  if (!wanted.size) return documents.map(() => 0);
  const sets = documents.map((text) => new Set(terms(text)));
  const weight = new Map(
    [...wanted].map((term) => {
      const seen = sets.filter((set) => set.has(term)).length;
      return [term, Math.log(1 + documents.length / (1 + seen))] as const;
    }),
  );
  return sets.map((set) => {
    let score = 0;
    for (const [term, value] of weight) if (set.has(term)) score += value;
    return score / Math.sqrt(1 + set.size / 40);
  });
}
