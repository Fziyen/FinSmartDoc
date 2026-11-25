import { beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_CHUNKING_OPTIONS,
  chunkDocument,
  chunkSpans,
  type ChunkDraft,
  type ChunkingOptions,
} from '../src/chunking/chunker.js';
import { embeddingInput } from '../src/chunking/embedding-input.js';
import { parseDocument } from '../src/parsing/index.js';
import type { ParsedDocument, ParsedUnit } from '../src/parsing/types.js';
import { ALL_FIXTURES, FIXTURES, loadFixture, mimeFor } from './helpers.js';

const parsed = new Map<string, ParsedDocument>();

beforeAll(async () => {
  for (const name of ALL_FIXTURES) {
    parsed.set(name, await parseDocument(await loadFixture(name), mimeFor(name)));
  }
});

function doc(name: string): ParsedDocument {
  const d = parsed.get(name);
  if (!d) throw new Error(`fixture not parsed: ${name}`);
  return d;
}

function unitOf(d: ParsedDocument, chunk: ChunkDraft): ParsedUnit {
  const u = d.units.find((x) => x.ordinal === chunk.unitOrdinal);
  if (!u) throw new Error('unit not found');
  return u;
}

const SMALL: ChunkingOptions = { targetChars: 300, maxChars: 450, overlapChars: 80, minChars: 60 };
const segmenter = new Intl.Segmenter('fi', { granularity: 'sentence' });

/** Synthetic Finnish text: paragraphs of distinct, numbered sentences. */
function finnishText(paragraphs: number, sentencesPerParagraph: number): string {
  return Array.from({ length: paragraphs }, (_, p) =>
    Array.from(
      { length: sentencesPerParagraph },
      (_, s) => `Kappaleen ${p + 1} lause ${s + 1} kertoo sopimuksen ehdoista ja maksuajasta.`,
    ).join(' '),
  ).join('\n\n');
}

describe('chunkDocument on fixtures (both languages)', () => {
  it.each(ALL_FIXTURES)('%s: content equals unit.text.slice(charStart, charEnd)', (name) => {
    const d = doc(name);
    const { chunks } = chunkDocument(d.units);
    expect(chunks.length).toBeGreaterThan(0);
    for (const c of chunks) {
      expect(unitOf(d, c).text.slice(c.charStart, c.charEnd)).toBe(c.content);
    }
  });

  it.each(ALL_FIXTURES)('%s: chunks respect maxChars and have sequential indexes', (name) => {
    const { chunks } = chunkDocument(doc(name).units);
    expect(chunks.map((c) => c.chunkIndex)).toEqual(chunks.map((_, i) => i));
    for (const c of chunks) {
      expect(c.content.length).toBeLessThanOrEqual(DEFAULT_CHUNKING_OPTIONS.maxChars);
      expect(c.content).toBe(c.content.trim());
    }
  });

  it.each(ALL_FIXTURES)('%s: every word of every unit is covered by some chunk', (name) => {
    const d = doc(name);
    const { chunks } = chunkDocument(d.units, SMALL);
    for (const unit of d.units) {
      const covered = new Array<boolean>(unit.text.length).fill(false);
      for (const c of chunks.filter((x) => x.unitOrdinal === unit.ordinal)) {
        for (let i = c.charStart; i < c.charEnd; i++) covered[i] = true;
      }
      for (let i = 0; i < unit.text.length; i++) {
        if (!/\s/.test(unit.text[i] ?? ''))
          expect(covered[i], `${name} unit ${unit.ordinal} @${i}`).toBe(true);
      }
    }
  });

  it('labels PDF chunks with page numbers and no section data', () => {
    const { chunks } = chunkDocument(doc(FIXTURES.contractEnPdf).units);
    expect(new Set(chunks.map((c) => c.pageNumber))).toEqual(new Set([1, 2, 3]));
    for (const c of chunks) {
      expect(c.sectionHeading).toBeNull();
      expect(c.paragraphStart).toBeNull();
    }
  });

  it('labels DOCX chunks with section heading and paragraph range', () => {
    const { chunks } = chunkDocument(doc(FIXTURES.sopimusFiDocx).units);
    const viivastys = chunks.find((c) => c.sectionHeading === '3.2 Viivästyskorko');
    expect(viivastys).toMatchObject({ pageNumber: null, paragraphStart: 0, paragraphEnd: 1 });
  });

  it('maps DOCX paragraph ranges correctly when a section is split', () => {
    const d = doc(FIXTURES.techSpecEnDocx);
    const { chunks } = chunkDocument(d.units, SMALL);
    const section = chunks.filter((c) => c.sectionHeading === '2.2 Non-functional requirements');
    expect(section.length).toBeGreaterThan(3);
    const unit = unitOf(d, section[0] as ChunkDraft);
    if (unit.kind !== 'section') throw new Error('expected section');
    for (const c of section) {
      const startPara = c.paragraphStart ?? -1;
      const endPara = c.paragraphEnd ?? -1;
      expect(unit.paragraphOffsets[startPara]).toBeLessThanOrEqual(c.charStart);
      expect(unit.paragraphOffsets[endPara]).toBeLessThan(c.charEnd);
      const nextStart = unit.paragraphOffsets[endPara + 1] ?? Infinity;
      expect(c.charEnd).toBeLessThanOrEqual(nextStart);
    }
    expect(section[0]?.paragraphStart).toBe(0);
    expect(section.at(-1)?.paragraphEnd).toBe(2);
  });

  it('detects the language per chunk in a mixed document', () => {
    const { chunks, documentLanguage } = chunkDocument(doc(FIXTURES.mixedPdf).units);
    expect(documentLanguage).toBe('en');
    expect(chunks.map((c) => [c.pageNumber, c.language, c.tsConfig])).toEqual([
      [1, 'en', 'english'],
      [2, 'fi', 'finnish'],
    ]);
  });

  it('produces no chunks for empty (scanned) pages', () => {
    const { chunks } = chunkDocument(doc(FIXTURES.mixedPdf).units);
    expect(chunks.some((c) => c.pageNumber === 3)).toBe(false);
  });

  it('uses Finnish text search for a Finnish document, including short table rows', () => {
    const { chunks } = chunkDocument(doc(FIXTURES.sopimusFiDocx).units);
    expect(new Set(chunks.map((c) => c.tsConfig))).toEqual(new Set(['finnish']));
  });

  it.each([FIXTURES.fakturaSvPdf, FIXTURES.avtalSvDocx])(
    '%s: uses Swedish text search for a Swedish document',
    (name) => {
      const { chunks, documentLanguage } = chunkDocument(doc(name).units);
      expect(documentLanguage).toBe('sv');
      expect(new Set(chunks.map((c) => c.tsConfig))).toEqual(new Set(['swedish']));
    },
  );
});

describe('chunkSpans', () => {
  it('starts every chunk at a sentence boundary and overlaps by whole sentences', () => {
    const text = finnishText(3, 8);
    const spans = chunkSpans(text, segmenter, SMALL);
    expect(spans.length).toBeGreaterThan(3);

    const sentenceStarts = new Set<number>();
    for (const m of text.matchAll(/Kappaleen/g)) sentenceStarts.add(m.index);
    for (const s of spans) expect(sentenceStarts.has(s.start)).toBe(true);

    for (let i = 1; i < spans.length; i++) {
      const prev = spans[i - 1];
      const cur = spans[i];
      if (!prev || !cur) continue;
      expect(cur.start).toBeGreaterThan(prev.start); // progress
      expect(cur.end).toBeGreaterThan(prev.end); // every chunk adds new text
      expect(Math.max(0, prev.end - cur.start)).toBeLessThanOrEqual(SMALL.overlapChars);
    }
  });

  it('keeps chunks within maxChars and mostly near the target', () => {
    const spans = chunkSpans(finnishText(4, 10), segmenter, SMALL);
    const lengths = spans.map((s) => s.end - s.start);
    for (const len of lengths) expect(len).toBeLessThanOrEqual(SMALL.maxChars);
    for (const len of lengths.slice(0, -1)) expect(len).toBeGreaterThan(SMALL.targetChars / 2);
  });

  it('produces no overlap when overlapChars is 0', () => {
    const spans = chunkSpans(finnishText(2, 10), segmenter, { ...SMALL, overlapChars: 0 });
    for (let i = 1; i < spans.length; i++) {
      expect(spans[i]?.start).toBeGreaterThanOrEqual(spans[i - 1]?.end ?? 0);
    }
  });

  it('hard-splits a sentence longer than maxChars at whitespace', () => {
    const giant = Array.from({ length: 200 }, (_, i) => `sana${i}`).join(' ');
    const spans = chunkSpans(giant, segmenter, SMALL);
    expect(spans.length).toBeGreaterThan(1);
    for (const s of spans) {
      expect(s.end - s.start).toBeLessThanOrEqual(SMALL.maxChars);
      expect(giant[s.start - 1] ?? ' ').toBe(' '); // never cuts inside a word
    }
  });

  it('merges a short tail into the previous chunk', () => {
    // Two sentences that fill the target, then a tiny last sentence.
    const text = `${'A'.repeat(140)}. ${'B'.repeat(140)}. Loppu.`;
    const spans = chunkSpans(text, segmenter, { ...SMALL, overlapChars: 0 });
    expect(spans).toEqual([{ start: 0, end: text.length }]);
  });

  it('returns nothing for empty or whitespace-only text', () => {
    expect(chunkSpans('', segmenter, SMALL)).toEqual([]);
    expect(chunkSpans(' \n\n  ', segmenter, SMALL)).toEqual([]);
  });

  it('rejects inconsistent options', () => {
    expect(() =>
      chunkDocument([], { targetChars: 500, maxChars: 400, overlapChars: 0, minChars: 100 }),
    ).toThrow(RangeError);
    expect(() =>
      chunkDocument([], { targetChars: 500, maxChars: 600, overlapChars: 500, minChars: 100 }),
    ).toThrow(RangeError);
  });
});

describe('embeddingInput', () => {
  const base = { content: 'Maksuaika on 30 päivää.', pageNumber: null, sectionHeading: null };

  it('prefixes document and location when enabled', () => {
    expect(embeddingInput({ ...base, pageNumber: 2 }, 'Lasku 2026-0142', true)).toBe(
      'Document: Lasku 2026-0142 · Page 2\n\nMaksuaika on 30 päivää.',
    );
    expect(embeddingInput({ ...base, sectionHeading: '3.2 Viivästyskorko' }, 'Sopimus', true)).toBe(
      'Document: Sopimus · Section: 3.2 Viivästyskorko\n\nMaksuaika on 30 päivää.',
    );
  });

  it('returns the raw content when disabled', () => {
    expect(embeddingInput(base, 'Sopimus', false)).toBe(base.content);
  });
});
