export const UPDATE_GUIDE_URL = "https://github.com/Ownvero/nextdraft/blob/main/README.md#keeping-up-to-date";

export interface UpdateInfo {
  status: "archive" | "error" | "current" | "available" | "ahead" | "diverged";
  localSha?: string;
  remoteSha?: string;
  remoteFullSha?: string;
  commitCount?: number;
  changedFiles?: string[];
  compareUrl?: string;
  latestMessage?: string;
  error?: string;
}

export function updateStatusMessage(info: UpdateInfo): string {
  switch (info.status) {
    case "archive":
      return "Automatic updates are unavailable for this source archive.";
    case "current":
      return "You're up to date with GitHub main.";
    case "available":
      return `Update available (${info.remoteSha})`;
    case "ahead":
      return "This checkout is ahead of GitHub main.";
    case "diverged":
      return "This checkout has diverged from GitHub main. A manual update is required.";
    default:
      return info.error || "Couldn't verify whether an update is available. Try again.";
  }
}
