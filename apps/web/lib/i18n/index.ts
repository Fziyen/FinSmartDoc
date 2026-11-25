import { ApiError } from '../api';
import type { FileKind } from '../format';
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
 * "p. N", DOCX sections "§ Heading, ¶ a–b" and sheets "Sheet, rows a–b"; pages and
 * rows are rebuilt from their numbers, and only the fallback heading needs replacing.
 */
export function citationLocation(
  t: Messages,
  c: {
    pageNumber: number | null;
    location: string;
    sheetName?: string | null;
    rowStart?: number | null;
    rowEnd?: number | null;
  },
): string {
  if (c.pageNumber !== null) return t.document.pageShort(c.pageNumber);
  if (c.rowStart !== null && c.rowStart !== undefined) {
    const rows = t.document.rows(c.rowStart, c.rowEnd ?? c.rowStart);
    // CSV files have no sheet name.
    return c.sheetName ? `${c.sheetName}, ${rows}` : rows.charAt(0).toUpperCase() + rows.slice(1);
  }
  return c.location.replace(/^§ Introduction\b/, `§ ${t.document.introduction}`);
}

/** "PDF", "Word document", "Excel workbook" or "CSV file". */
export function fileKindLabel(t: Messages, kind: FileKind): string {
  if (kind === 'PDF') return t.document.pdf;
  if (kind === 'XLSX') return t.document.xlsx;
  if (kind === 'CSV') return t.document.csv;
  return t.document.word;
}

/** "3 pages", "5 sections" or "2 sheets": what a document's units are called. */
export function unitCountLabel(t: Messages, kind: FileKind, n: number): string {
  if (kind === 'PDF') return t.document.pages(n);
  if (kind === 'XLSX' || kind === 'CSV') return t.document.sheets(n);
  return t.document.sections(n);
}

/** The details-table label for the unit count. */
export function unitCountHeading(t: Messages, kind: FileKind): string {
  if (kind === 'PDF') return t.document.pagesLabel;
  if (kind === 'XLSX' || kind === 'CSV') return t.document.sheetsLabel;
  return t.document.sectionsLabel;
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
