import { ApiError } from '../api';
import type { Locale } from './config';
import { en, type Messages } from './en';
import { fi } from './fi';
import { sv } from './sv';

export * from './config';
export type { Messages };

export const messages: Record<Locale, Messages> = { en, fi, sv };

/**
 * A user-facing message for any thrown value: known API error codes in the current
 * language, otherwise the error's own text.
 */
export function errorMessage(t: Messages, err: unknown): string {
  if (err instanceof ApiError) {
    const known = (t.errors as Record<string, string | undefined>)[err.code];
    if (known) return known;
  }
  return err instanceof Error ? err.message : String(err);
}

/**
 * A citation's location in the interface language. The server labels PDF pages
 * "p. N" and DOCX sections "§ Heading, ¶ a–b"; only the page abbreviation and the
 * fallback heading are words.
 */
export function citationLocation(
  t: Messages,
  c: { pageNumber: number | null; location: string },
): string {
  if (c.pageNumber !== null) return t.document.pageShort(c.pageNumber);
  return c.location.replace(/^§ Introduction\b/, `§ ${t.document.introduction}`);
}

/** Setup help for a local model server; Ollama's names the site's own origin. */
export function providerHint(
  t: Messages,
  id: keyof Messages['localAi']['hints'],
  siteOrigin: string,
): string {
  const hints = t.localAi.hints;
  return id === 'ollama' ? hints.ollama(siteOrigin) : hints[id];
}
