// Shared by the chat UI and the server.

export const IMAGE_EXTS = [".png", ".jpg", ".jpeg", ".webp"];
export const DOCUMENT_EXTS = [".pdf", ".docx", ".txt", ".md", ".csv"];
export const ATTACHMENT_EXTS = [...IMAGE_EXTS, ...DOCUMENT_EXTS];
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
export const MAX_FILES_PER_MESSAGE = 8;

/** Sent when the user attaches files without writing anything. */
export const FILES_ONLY_PROMPT = "Take a look at the attached files.";

export interface ChatFile {
  id: string;
  name: string;
  kind: "image" | "document";
}

/** Why a file can't be attached, or null when its type is fine. */
export function attachmentTypeError(name: string): string | null {
  const ext = name.match(/\.[a-z0-9]+$/i)?.[0].toLowerCase() ?? "";
  if (ATTACHMENT_EXTS.includes(ext)) return null;
  if ([".mp4", ".mov", ".m4v", ".mkv", ".webm"].includes(ext)) return `"${name}" is a video. Use + Video or + Reference instead.`;
  if ([".heic", ".heif"].includes(ext)) return `"${name}" is an iPhone HEIC photo. Save it as JPG or PNG first.`;
  if (ext === ".doc") return `"${name}" is an old Word format. Save it as .docx or PDF first.`;
  return `"${name}" can't be attached. Use PNG, JPG, WebP, PDF, Word (.docx), TXT, MD or CSV.`;
}
