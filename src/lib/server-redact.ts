import { scrubSecretsFromText } from "./redact";
import { readDb } from "./store";

/** Scrub a route's error even if the database itself is unavailable. */
export function scrubCurrentSecrets(text: string): string {
  try {
    return scrubSecretsFromText(text, readDb().settings);
  } catch {
    return scrubSecretsFromText(text);
  }
}
