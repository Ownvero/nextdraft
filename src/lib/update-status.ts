export const UPDATE_GUIDE_URL = "https://github.com/Ownvero/nextdraft/blob/main/docs/UPDATES.md";

export interface UpdateInfo {
  status: "archive" | "error" | "current" | "available" | "ahead" | "diverged" | "installed" | "waiting" | "queued";
  localSha?: string;
  remoteSha?: string;
  remoteFullSha?: string;
  releaseTag?: string;
  releaseUrl?: string;
  releaseNotes?: string;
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
      return `You're up to date with the stable release (${info.releaseTag}).`;
    case "installed":
      return `Installed ${info.releaseTag}. Restart Nextdraft to finish.`;
    case "queued":
      return `Update ${info.releaseTag} is ready. Close the server and reopen the Nextdraft shortcut or run npm run app to install.`;
    case "waiting":
      return "Waiting for the first stable release with cross-platform updates.";
    case "available":
      return `Nextdraft ${info.releaseTag} is available.`;
    case "ahead":
      return `This copy is newer than the stable release (${info.releaseTag}).`;
    case "diverged":
      return "This checkout has diverged from the stable release. A manual update is required.";
    default:
      return info.error || "Couldn't verify whether an update is available. Try again.";
  }
}
