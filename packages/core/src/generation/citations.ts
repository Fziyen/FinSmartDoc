import type { RankedChunk } from '../retrieval/retrieve.js';
import { locationLabel } from './prompt.js';
import type { StructuredAnswer } from './provider.js';

export interface Citation {
  /** Marker used in the answer text, e.g. "C2". */
  alias: string;
  chunkId: string;
  documentId: string;
  documentTitle: string;
  filename: string;
  unitId: string;
  pageNumber: number | null;
  headingPath: string[] | null;
  sectionHeading: string | null;
  paragraphStart: number | null;
  paragraphEnd: number | null;
  sheetName: string | null;
  rowStart: number | null;
  rowEnd: number | null;
  /** "p. 2", "§ 3.2 Viivästyskorko, ¶ 1–2" or "Myynti, rows 2–14". */
  location: string;
  /** Supporting text shown to the user. */
  snippet: string;
  /** True when the model's quote was found verbatim (modulo whitespace/case) in the chunk. */
  quoteVerified: boolean;
  /** Passage to highlight, as offsets into the unit text (page or section). */
  highlight: { charStart: number; charEnd: number };
}

export interface ResolvedAnswer {
  answer: string;
  found: boolean;
  citations: Citation[];
}

const SNIPPET_CHARS = 240;
const MARKER_RE = /\[(C\d+)\]/g;

/**
 * Turns the model's output into citations the server can vouch for (design rule 5):
 *  - citations to ids that were not retrieved are dropped, and so are their markers
 *  - each quote is checked against the chunk text; verified quotes become exact
 *    highlight offsets, unverified ones fall back to the start of the chunk
 *  - markers used in the answer without a citations entry still get a citation
 *  - an abstention (found = false) carries no citations
 */
export function resolveCitations(
  output: StructuredAnswer,
  retrieved: readonly RankedChunk[],
): ResolvedAnswer {
  const byAlias = new Map(retrieved.map((c, i) => [`C${i + 1}`, c]));

  if (!output.found) {
    return { answer: output.answer.replace(MARKER_RE, '').trim(), found: false, citations: [] };
  }

  const citations = new Map<string, Citation>();
  for (const { chunk: alias, quote } of output.citations) {
    const chunk = byAlias.get(alias.trim());
    if (!chunk || citations.has(alias)) continue;
    citations.set(alias, buildCitation(alias, chunk, quote));
  }
  for (const [, alias] of output.answer.matchAll(MARKER_RE)) {
    const chunk = alias ? byAlias.get(alias) : undefined;
    if (alias && chunk && !citations.has(alias)) {
      citations.set(alias, buildCitation(alias, chunk, ''));
    }
  }

  const answer = output.answer
    .replace(MARKER_RE, (marker, alias: string) => (citations.has(alias) ? marker : ''))
    .replace(/ {2,}/g, ' ')
    .trim();

  // Order citations by first appearance in the answer, then the rest.
  const order = [...answer.matchAll(MARKER_RE)].map((m) => m[1]);
  const sorted = [...citations.values()].sort(
    (a, b) => rank(order, a.alias) - rank(order, b.alias),
  );
  return { answer, found: true, citations: sorted };
}

function rank(order: (string | undefined)[], alias: string): number {
  const i = order.indexOf(alias);
  return i === -1 ? Number.MAX_SAFE_INTEGER : i;
}

function buildCitation(alias: string, chunk: RankedChunk, quote: string): Citation {
  const match = quote.trim() ? findQuote(chunk.content, quote) : null;
  const snippet = match
    ? chunk.content.slice(match.start, match.end)
    : truncate(chunk.content, SNIPPET_CHARS);
  return {
    alias,
    chunkId: chunk.chunkId,
    documentId: chunk.documentId,
    documentTitle: chunk.documentTitle,
    filename: chunk.filename,
    unitId: chunk.unitId,
    pageNumber: chunk.pageNumber,
    headingPath: chunk.headingPath,
    sectionHeading: chunk.sectionHeading,
    paragraphStart: chunk.paragraphStart,
    paragraphEnd: chunk.paragraphEnd,
    sheetName: chunk.sheetName,
    rowStart: chunk.rowStart,
    rowEnd: chunk.rowEnd,
    location: locationLabel(chunk),
    snippet,
    quoteVerified: match !== null,
    highlight: match
      ? { charStart: chunk.charStart + match.start, charEnd: chunk.charStart + match.end }
      : { charStart: chunk.charStart, charEnd: chunk.charEnd },
  };
}

/**
 * Finds `quote` in `text`, tolerating differences in whitespace and letter case
 * (models sometimes reflow line breaks). Returns offsets into the original text.
 */
export function findQuote(text: string, quote: string): { start: number; end: number } | null {
  const exact = text.indexOf(quote);
  if (exact !== -1) return { start: exact, end: exact + quote.length };

  const words = quote.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const pattern = new RegExp(words.map(escapeRegExp).join('\\s+'), 'iu');
  const m = pattern.exec(text);
  return m ? { start: m.index, end: m.index + m[0].length } : null;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.lastIndexOf(' ', max);
  return `${text.slice(0, cut > max / 2 ? cut : max)}…`;
}
