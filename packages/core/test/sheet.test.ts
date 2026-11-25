import { describe, expect, it } from 'vitest';
import { chunkDocument, sheetSpans } from '../src/chunking/chunker.js';
import { embeddingInput } from '../src/chunking/embedding-input.js';
import { parseCsv, parseDocument, parseXlsx } from '../src/parsing/index.js';
import {
  buildSheetUnit,
  cellText,
  columnLetter,
  sniffDelimiter,
  type RawSheet,
} from '../src/parsing/sheet.js';
import { DocumentParseError, XLSX_MIME, type ParsedUnit } from '../src/parsing/types.js';
import { FIXTURES, loadFixture } from './helpers.js';

type SheetUnit = Extract<ParsedUnit, { kind: 'sheet' }>;

function sheets(units: readonly ParsedUnit[]): SheetUnit[] {
  return units.filter((u): u is SheetUnit => u.kind === 'sheet');
}

function unit(sheet: RawSheet, maxRows?: number): SheetUnit {
  const result = buildSheetUnit(sheet, 0, maxRows);
  if (!result) throw new Error('expected a unit');
  return result.unit;
}

const csv = (text: string) => parseCsv(new TextEncoder().encode(text));

describe('parseXlsx', () => {
  it('makes one unit per non-empty sheet, in workbook order', async () => {
    const doc = await parseXlsx(await loadFixture(FIXTURES.laskutFiXlsx));
    const units = sheets(doc.units);
    // "Muistiinpanot" is empty and is skipped.
    expect(units.map((u) => [u.ordinal, u.sheetName])).toEqual([
      [0, 'Laskut'],
      [1, 'Yhteystiedot'],
    ]);
    expect(doc.warnings).toEqual([]);
  });

  it('turns rows into header-labelled lines and keeps spreadsheet row numbers', async () => {
    const [laskut] = sheets((await parseXlsx(await loadFixture(FIXTURES.laskutFiXlsx))).units);
    if (!laskut) throw new Error('no sheet');
    expect(laskut.columns).toEqual(['Laskunumero', 'Asiakas', 'Summa (€)', 'Eräpäivä', 'Maksettu']);
    // Header is row 1; row 20 is empty, so it has no line.
    expect(laskut.rowNumbers[0]).toBe(2);
    expect(laskut.rowNumbers).not.toContain(20);
    expect(laskut.rowNumbers.at(-1)).toBe(42);

    const lines = laskut.text.split('\n');
    expect(lines).toHaveLength(laskut.rowNumbers.length);
    // Dates as YYYY-MM-DD, booleans as TRUE/FALSE, floats without binary noise.
    expect(lines.at(-1)).toBe(
      'Laskunumero: 2026-0142 | Asiakas: Kuvitteellinen Kauppa Oy | Summa (€): 6224.8 | Eräpäivä: 2026-12-14 | Maksettu: FALSE',
    );
    expect(laskut.rows.at(-1)).toEqual([
      '2026-0142',
      'Kuvitteellinen Kauppa Oy',
      '6224.8',
      '2026-12-14',
      'FALSE',
    ]);
    laskut.rowOffsets.forEach((offset, i) => {
      expect(laskut.text.slice(offset).split('\n')[0]).toBe(lines[i]);
    });
  });

  it('finds a header row that follows empty rows', async () => {
    const [, contacts] = sheets((await parseXlsx(await loadFixture(FIXTURES.laskutFiXlsx))).units);
    expect(contacts?.columns).toEqual(['Yritys', 'Yhteyshenkilö', 'Puhelin', 'Sähköposti']);
    expect(contacts?.rowNumbers).toEqual([3, 4, 5]);
  });

  it('rejects bytes that are not an XLSX workbook', async () => {
    await expect(parseDocument(new TextEncoder().encode('not a zip'), XLSX_MIME)).rejects.toThrow(
      DocumentParseError,
    );
  });
});

describe('parseCsv', () => {
  it('reads comma-separated files with quoted commas, quotes and line breaks', async () => {
    const [u] = sheets(parseCsv(await loadFixture(FIXTURES.budgetEnCsv)).units);
    expect(u?.sheetName).toBeNull();
    expect(u?.columns).toEqual(['Department', 'Cost centre', 'Budget 2026 (EUR)', 'Notes']);
    expect(u?.rowNumbers).toEqual([2, 3, 4, 5, 6]);
    const lines = u?.text.split('\n') ?? [];
    expect(lines[0]).toContain('Notes: Includes two new hires, starting in March');
    expect(lines[1]).toContain('Notes: Cloud hosting moves to the "EU North" region');
    // A line break inside a cell becomes a space, so one record stays one line.
    expect(lines[2]).toContain('Notes: Trade fair in Tampere and two webinars');
    // Empty cells are left out of the line but kept in the table.
    expect(lines[3]).toBe('Department: Finance | Cost centre: CC-100 | Budget 2026 (EUR): 143000');
    expect(u?.rows[3]).toEqual(['Finance', 'CC-100', '143000', '']);
  });

  it('reads semicolon-separated files with decimal commas (Nordic Excel export)', async () => {
    const [u] = sheets(parseCsv(await loadFixture(FIXTURES.kostnaderSvCsv)).units);
    expect(u?.columns).toEqual(['Kostnadsställe', 'Beskrivning', 'Belopp (€)', 'Datum']);
    expect(u?.text.split('\n')[0]).toBe(
      'Kostnadsställe: Molntjänst | Beskrivning: Drift av molntjänst november 2026 | Belopp (€): 2 400,00 | Datum: 20.11.2026',
    );
  });

  it('falls back to Windows-1252 when the file is not valid UTF-8', () => {
    // "Määrä;Hinta\nÄes;5" in Windows-1252: Ä = 0xC4, ä = 0xE4.
    const bytes = Uint8Array.from([
      0x4d, 0xe4, 0xe4, 0x72, 0xe4, 0x3b, 0x48, 0x69, 0x6e, 0x74, 0x61, 0x0a, 0xc4, 0x65, 0x73,
      0x3b, 0x35,
    ]);
    const [u] = sheets(parseCsv(bytes).units);
    expect(u?.text).toBe('Määrä: Äes | Hinta: 5');
  });

  it('strips a UTF-8 byte order mark', () => {
    const [u] = sheets(csv('﻿Name,Amount\nA,1').units);
    expect(u?.columns).toEqual(['Name', 'Amount']);
  });

  it('uses column letters when the first row is data, not a header', () => {
    const [u] = sheets(csv('2026-01-01,100\n2026-02-01,200\n').units);
    expect(u?.columns).toEqual(['A', 'B']);
    expect(u?.rowNumbers).toEqual([1, 2]);
    expect(u?.text).toBe('A: 2026-01-01 | B: 100\nA: 2026-02-01 | B: 200');
  });

  it('fails on a file without data', () => {
    expect(() => csv('\n\n')).toThrow(DocumentParseError);
  });
});

describe('buildSheetUnit', () => {
  it('drops columns that are empty in every data row and labels gaps by letter', () => {
    const u = unit({
      name: 'S',
      grid: [
        [null, 'Name', 'Unused', null],
        [null, 'A', null, 'x'],
        [null, 'B', null, null],
      ],
    });
    expect(u.columns).toEqual(['Name', 'D']);
    expect(u.text).toBe('Name: A | D: x\nName: B');
  });

  it('does not take a row of numbers or repeated labels as the header', () => {
    expect(
      unit({
        name: 'S',
        grid: [
          ['Year', 2026],
          ['a', 1],
        ],
      }).columns,
    ).toEqual(['A', 'B']);
    expect(
      unit({
        name: 'S',
        grid: [
          ['x', 'x'],
          ['a', 'b'],
        ],
      }).columns,
    ).toEqual(['A', 'B']);
    expect(
      unit({
        name: 'S',
        grid: [
          ['1 200,50', 'Total'],
          ['a', 'b'],
        ],
      }).columns,
    ).toEqual(['A', 'B']);
  });

  it('stops at the row limit', () => {
    const grid = [['n'], ...Array.from({ length: 10 }, (_, i) => [`v${i}`])];
    const result = buildSheetUnit({ name: 'S', grid }, 0, 4);
    expect(result?.truncated).toBe(true);
    expect(result?.unit.rowNumbers).toEqual([2, 3, 4, 5]);
  });

  it('returns null for a sheet with only empty rows', () => {
    expect(buildSheetUnit({ name: 'S', grid: [[], [null, '']] }, 0)).toBeNull();
  });
});

describe('cell helpers', () => {
  it('formats cell values for text', () => {
    expect(cellText(0.1 + 0.2)).toBe('0.3');
    expect(cellText(new Date('2026-03-01T00:00:00Z'))).toBe('2026-03-01');
    expect(cellText(new Date('2026-03-01T08:30:00Z'))).toBe('2026-03-01 08:30:00');
    expect(cellText(true)).toBe('TRUE');
    expect(cellText('  two\nlines ')).toBe('two lines');
    expect(cellText(null)).toBe('');
  });

  it('names columns like Excel', () => {
    expect([0, 25, 26, 27, 701, 702].map(columnLetter)).toEqual([
      'A',
      'Z',
      'AA',
      'AB',
      'ZZ',
      'AAA',
    ]);
  });

  it('picks the most frequent delimiter outside quotes', () => {
    expect(sniffDelimiter('a,b,c\n1,2,3')).toBe(',');
    expect(sniffDelimiter('a;b;c\n1,5;2,5;3')).toBe(';');
    expect(sniffDelimiter('a\tb\n1\t2')).toBe('\t');
    expect(sniffDelimiter('"x;y;z",b\n')).toBe(',');
    expect(sniffDelimiter('single')).toBe(',');
  });
});

describe('chunking sheet units', () => {
  const grid = [
    ['Invoice', 'Customer', 'Amount'],
    ...Array.from({ length: 30 }, (_, i) => [`2026-${100 + i}`, `Customer ${i}`, 1000 + i]),
  ];
  const sheet = unit({ name: 'Ledger', grid });
  const options = { targetChars: 300, maxChars: 450, overlapChars: 80, minChars: 60 };

  it('packs whole rows, without overlap, and reports the spreadsheet row range', () => {
    const { chunks } = chunkDocument([sheet], options);
    expect(chunks.length).toBeGreaterThan(1);
    let expectedStart = 2;
    for (const c of chunks) {
      expect(sheet.text.slice(c.charStart, c.charEnd)).toBe(c.content);
      expect(c.content.length).toBeLessThanOrEqual(options.maxChars);
      expect(c).toMatchObject({ sheetName: 'Ledger', pageNumber: null, sectionHeading: null });
      // Rows follow on from the previous chunk; each chunk starts and ends on a row boundary.
      expect(c.rowStart).toBe(expectedStart);
      expect(c.content.split('\n')).toHaveLength((c.rowEnd ?? 0) - (c.rowStart ?? 0) + 1);
      expect(c.content.startsWith('Invoice: ')).toBe(true);
      expectedStart = (c.rowEnd ?? 0) + 1;
    }
    expect(chunks.at(-1)?.rowEnd).toBe(31);
  });

  it('hard-splits a row longer than maxChars', () => {
    const long = unit({ name: 'S', grid: [['Note'], ['word '.repeat(200)], ['short']] });
    const spans = sheetSpans(long.text, long.rowOffsets, options);
    expect(spans.length).toBeGreaterThan(2);
    for (const s of spans) expect(s.end - s.start).toBeLessThanOrEqual(options.maxChars);
    const { chunks } = chunkDocument([long], options);
    expect(chunks[0]).toMatchObject({ rowStart: 2, rowEnd: 2 });
    expect(chunks.at(-1)?.rowEnd).toBe(3);
  });

  it('adds the sheet and rows to the embedding header', () => {
    const base = { content: 'x', pageNumber: null, sectionHeading: null };
    expect(
      embeddingInput({ ...base, sheetName: 'Laskut', rowStart: 2, rowEnd: 11 }, 'Laskut', true),
    ).toBe('Document: Laskut · Sheet: Laskut · Rows 2–11\n\nx');
    expect(
      embeddingInput({ ...base, sheetName: null, rowStart: 4, rowEnd: 4 }, 'b.csv', true),
    ).toBe('Document: b.csv · Row 4\n\nx');
  });
});
