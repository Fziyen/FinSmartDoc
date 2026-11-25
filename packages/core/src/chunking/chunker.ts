import {
  TS_CONFIG_BY_LANGUAGE,
  detectDocumentLanguage,
  resolveLanguage,
  type Language,
  type TsConfigName,
} from '../language/detect.js';
import type { ParsedUnit } from '../parsing/types.js';

/**
 * Structure-aware chunker (see docs/PLAN.md §5).
 *
 *  1. Chunks never cross a unit (PDF page / DOCX section), so every citation has one location.
 *  2. Text is cut into "atoms": sentences inside paragraphs (Intl.Segmenter), with a hard
 *     split at whitespace for sentences longer than `maxChars`.
 *  3. Atoms are packed greedily up to `targetChars` (never above `maxChars`).
 *  4. Consecutive chunks overlap by whole sentences, at most `overlapChars`.
 *  5. A short tail is merged into the previous chunk of the same unit.
 *
 * Invariant: unit.text.slice(charStart, charEnd) === content.
 * Pure function: no I/O, deterministic for the same input and options.
 */

export interface ChunkingOptions {
  targetChars: number;
  maxChars: number;
  overlapChars: number;
  minChars: number;
}

export const DEFAULT_CHUNKING_OPTIONS: Readonly<ChunkingOptions> = {
  targetChars: 1200,
  maxChars: 1800,
  overlapChars: 200,
  minChars: 200,
};

export interface ChunkDraft {
  /** Order within the document. */
  chunkIndex: number;
  /** `ordinal` of the unit this chunk belongs to. */
  unitOrdinal: number;
  pageNumber: number | null;
  sectionHeading: string | null;
  paragraphStart: number | null;
  paragraphEnd: number | null;
  charStart: number;
  charEnd: number;
  content: string;
  language: Language;
  tsConfig: TsConfigName;
  tokenEstimate: number;
}

export interface ChunkDocumentResult {
  chunks: ChunkDraft[];
  /** Dominant document language, used as the fallback for short chunks. */
  documentLanguage: Language;
}

interface Span {
  start: number;
  end: number;
}

export function validateChunkingOptions(o: ChunkingOptions): void {
  const ok =
    o.minChars > 0 &&
    o.minChars <= o.targetChars &&
    o.targetChars <= o.maxChars &&
    o.overlapChars >= 0 &&
    o.overlapChars < o.targetChars;
  if (!ok) {
    throw new RangeError(
      `Invalid chunking options: need 0 < min ≤ target ≤ max and 0 ≤ overlap < target (got ${JSON.stringify(o)})`,
    );
  }
}

export function chunkDocument(
  units: readonly ParsedUnit[],
  options: ChunkingOptions = DEFAULT_CHUNKING_OPTIONS,
): ChunkDocumentResult {
  validateChunkingOptions(options);
  const documentLanguage = detectDocumentLanguage(units.map((u) => u.text));
  const segmenter = new Intl.Segmenter(documentLanguage === 'other' ? 'en' : documentLanguage, {
    granularity: 'sentence',
  });

  const chunks: ChunkDraft[] = [];
  for (const unit of units) {
    for (const span of chunkSpans(unit.text, segmenter, options)) {
      const content = unit.text.slice(span.start, span.end);
      const language = resolveLanguage(content, documentLanguage);
      chunks.push({
        chunkIndex: chunks.length,
        unitOrdinal: unit.ordinal,
        pageNumber: unit.kind === 'page' ? unit.pageNumber : null,
        sectionHeading: unit.kind === 'section' ? (unit.headingPath.at(-1) ?? null) : null,
        paragraphStart:
          unit.kind === 'section' ? paragraphIndexAt(unit.paragraphOffsets, span.start) : null,
        paragraphEnd:
          unit.kind === 'section' ? paragraphIndexAt(unit.paragraphOffsets, span.end - 1) : null,
        charStart: span.start,
        charEnd: span.end,
        content,
        language,
        tsConfig: TS_CONFIG_BY_LANGUAGE[language],
        tokenEstimate: estimateTokens(content),
      });
    }
  }
  return { chunks, documentLanguage };
}

/** Rough token estimate (≈4 characters per token) for monitoring only. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** Index of the paragraph containing `offset` (offsets are ascending paragraph starts). */
function paragraphIndexAt(offsets: readonly number[], offset: number): number {
  let index = 0;
  for (let i = 0; i < offsets.length; i++) {
    if ((offsets[i] ?? Infinity) <= offset) index = i;
    else break;
  }
  return index;
}

// ---------------------------------------------------------------------------
// Span computation (exported for tests)
// ---------------------------------------------------------------------------

export function chunkSpans(
  text: string,
  segmenter: Intl.Segmenter,
  options: ChunkingOptions,
): Span[] {
  const atoms = toAtoms(text, segmenter, options.maxChars);
  if (atoms.length === 0) return [];

  const spans: Span[] = [];
  let first = 0; // first atom of the current chunk
  let mustReach = 0; // the chunk must include at least this atom (guarantees progress)

  while (first < atoms.length) {
    const at = (i: number) => atoms[i] as Span;

    // If the overlap would push the required atom over the limit, drop the overlap.
    if (at(mustReach).end - at(first).start > options.maxChars) first = mustReach;
    let last = Math.max(first, mustReach);

    while (last + 1 < atoms.length) {
      const length = at(last).end - at(first).start;
      const extended = at(last + 1).end - at(first).start;
      if (extended <= options.targetChars) last++;
      else if (length < options.minChars && extended <= options.maxChars) last++;
      else break;
    }

    spans.push({ start: at(first).start, end: at(last).end });
    if (last + 1 >= atoms.length) break;

    // Start the next chunk at the earliest atom inside the overlap window.
    const windowStart = at(last).end - options.overlapChars;
    let next = last + 1;
    if (options.overlapChars > 0) {
      for (let i = first + 1; i <= last; i++) {
        if (at(i).start >= windowStart) {
          next = i;
          break;
        }
      }
    }
    mustReach = last + 1;
    first = next;
  }

  return mergeShortTail(spans, options);
}

/**
 * Merges the last chunk into the previous one when it adds less than `minChars`
 * of new text (beyond the overlap) and the merged chunk still fits in `maxChars`.
 */
function mergeShortTail(spans: Span[], options: ChunkingOptions): Span[] {
  if (spans.length < 2) return spans;
  const tail = spans[spans.length - 1] as Span;
  const prev = spans[spans.length - 2] as Span;
  const newText = tail.end - Math.max(prev.end, tail.start);
  if (newText < options.minChars && tail.end - prev.start <= options.maxChars) {
    return [...spans.slice(0, -2), { start: prev.start, end: tail.end }];
  }
  return spans;
}

/** Sentences within paragraphs, trimmed, with over-long sentences hard-split. */
function toAtoms(text: string, segmenter: Intl.Segmenter, maxChars: number): Span[] {
  const atoms: Span[] = [];
  for (const paragraph of paragraphSpans(text)) {
    const slice = text.slice(paragraph.start, paragraph.end);
    for (const segment of segmenter.segment(slice)) {
      const span = trimSpan(
        text,
        paragraph.start + segment.index,
        paragraph.start + segment.index + segment.segment.length,
      );
      if (span) atoms.push(...hardSplit(text, span, maxChars));
    }
  }
  return atoms;
}

function paragraphSpans(text: string): Span[] {
  const spans: Span[] = [];
  const re = /\n{2,}/g;
  let start = 0;
  for (const m of text.matchAll(re)) {
    spans.push({ start, end: m.index });
    start = m.index + m[0].length;
  }
  spans.push({ start, end: text.length });
  return spans.filter((s) => s.end > s.start);
}

function trimSpan(text: string, start: number, end: number): Span | null {
  while (start < end && /\s/.test(text[start] ?? '')) start++;
  while (end > start && /\s/.test(text[end - 1] ?? '')) end--;
  return end > start ? { start, end } : null;
}

function hardSplit(text: string, span: Span, maxChars: number): Span[] {
  const out: Span[] = [];
  let { start } = span;
  while (span.end - start > maxChars) {
    let cut = start + maxChars;
    const lastSpace = text.lastIndexOf(' ', cut);
    if (lastSpace > start + maxChars / 2) cut = lastSpace;
    const piece = trimSpan(text, start, cut);
    if (piece) out.push(piece);
    start = cut;
  }
  const rest = trimSpan(text, start, span.end);
  if (rest) out.push(rest);
  return out;
}
