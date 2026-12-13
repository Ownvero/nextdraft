// Shared across route bundles in the local studio process. Never store access tokens here.
type Status = { percent: number; provider: "youtube" | "x"; cardId: string };
const processState = globalThis as typeof globalThis & {
  __nextdraftPublishing?: Set<string>;
  __nextdraftTransfers?: Map<string, Status>;
};
export const publishing = (processState.__nextdraftPublishing ??= new Set<string>());
export const transfers = (processState.__nextdraftTransfers ??= new Map<string, Status>());
