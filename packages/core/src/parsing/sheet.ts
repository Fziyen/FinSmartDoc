import { parse as parseCsvRecords } from 'csv-parse/sync';
import readExcelFile from 'read-excel-file/node';
import { normalizeInline } from './normalize.js';
import {
  DocumentParseError,
  ROW_SEPARATOR,
  type ParsedDocument,
  type ParsedUnit,
} from './types.js';

/**
 * Spreadsheet parsing (XLSX with read-excel-file, CSV with csv-parse; both pure JS).
 *
 * Each sheet becomes one unit (CSV has a single, unnamed sheet). Every non-empty
 * data row becomes one line of the unit text, and the line repeats the column
 * labels: "Asiakas: Acme Oy | Summa: 1200 | Eräpäivä: 2026-12-14". Repeating the
 * header keeps the invariant `unit.text.slice(charStart, charEnd) === content`
 * while still letting any chunk of rows be understood (and full-text searched by
 * column name) without the header row itself. Citations use the sheet name and the
 * spreadsheet row numbers, e.g. "Myynti, rows 2–14".
 */

/** Upper bound on data rows per document; the rest is dropped with a warning. */
export const MAX_SHEET_ROWS = 10_000;

type Cell = string | number | boolean | Date | null | undefined;

export interface RawSheet {
  name: string | null;
  /** Rows as stored; index i is spreadsheet row i + 1. */
  grid: readonly (readonly Cell[])[];
}

export async function parseXlsx(bytes: Uint8Array): Promise<ParsedDocument> {
  let sheets: RawSheet[];
  try {
    const result = await readExcelFile(
      Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    );
    sheets = result.map((s) => ({ name: s.sheet, grid: s.data as (readonly Cell[])[] }));
  } catch (err) {
    throw new DocumentParseError('Could not read XLSX', { cause: err });
  }
  return sheetsToDocument(sheets, 'XLSX');
}

export function parseCsv(bytes: Uint8Array): ParsedDocument {
  const text = decodeText(bytes);
  let records: string[][];
  try {
    records = parseCsvRecords(text, {
      delimiter: sniffDelimiter(text),
      bom: true,
      relax_column_count: true,
      relax_quotes: true,
      skip_empty_lines: false,
    });
  } catch (err) {
    throw new DocumentParseError('Could not read CSV', { cause: err });
  }
  return sheetsToDocument([{ name: null, grid: records }], 'CSV');
}

function sheetsToDocument(sheets: readonly RawSheet[], label: string): ParsedDocument {
  const warnings: string[] = [];
  const units: ParsedUnit[] = [];
  let budget = MAX_SHEET_ROWS;
  for (const sheet of sheets) {
    const where = sheet.name === null ? label : `sheet "${sheet.name}"`;
    if (budget <= 0) {
      warnings.push(`${where} skipped: row limit of ${MAX_SHEET_ROWS} reached`);
      continue;
    }
    const unit = buildSheetUnit(sheet, units.length, budget);
    if (!unit) continue;
    if (unit.truncated) {
      warnings.push(`${where} truncated after ${MAX_SHEET_ROWS} rows in total`);
    }
    budget -= unit.unit.rowNumbers.length;
    units.push(unit.unit);
  }
  if (units.length === 0) throw new DocumentParseError(`${label} contains no data`);
  return { units, warnings };
}

type SheetUnit = Extract<ParsedUnit, { kind: 'sheet' }>;

/** Exported for tests. Returns null for a sheet without data rows. */
export function buildSheetUnit(
  sheet: RawSheet,
  ordinal: number,
  maxRows = MAX_SHEET_ROWS,
): { unit: SheetUnit; truncated: boolean } | null {
  const cells = sheet.grid.map((row) => row.map(cellText));
  const nonEmpty = cells
    .map((row, index) => ({ row, rowNumber: index + 1 }))
    .filter(({ row }) => row.some(Boolean));
  if (nonEmpty.length === 0) return null;

  const first = nonEmpty[0];
  const header =
    first !== undefined && nonEmpty.length > 1 && looksLikeHeader(sheet.grid[first.rowNumber - 1])
      ? first.row
      : null;
  const dataRows = header ? nonEmpty.slice(1) : nonEmpty;
  const width = Math.max(...nonEmpty.map(({ row }) => row.length));

  // Columns that are empty in every data row are dropped (header-only columns too).
  const kept: number[] = [];
  for (let col = 0; col < width; col++) {
    if (dataRows.some(({ row }) => row[col])) kept.push(col);
  }
  const columns = kept.map((col) => header?.[col] || columnLetter(col));

  const truncated = dataRows.length > maxRows;
  const rows: string[][] = [];
  const rowNumbers: number[] = [];
  const rowOffsets: number[] = [];
  let text = '';
  for (const { row, rowNumber } of dataRows.slice(0, maxRows)) {
    const values = kept.map((col) => row[col] ?? '');
    const line = values
      .map((value, i) => (value ? `${columns[i] ?? ''}: ${value}` : null))
      .filter((part) => part !== null)
      .join(' | ');
    if (text) text += ROW_SEPARATOR;
    rowOffsets.push(text.length);
    text += line;
    rows.push(values);
    rowNumbers.push(rowNumber);
  }

  return {
    unit: {
      kind: 'sheet',
      ordinal,
      sheetName: sheet.name,
      columns,
      text,
      rowOffsets,
      rowNumbers,
      rows,
    },
    truncated,
  };
}

/** A header row holds only text labels: no numbers, dates or booleans. */
function looksLikeHeader(row: readonly Cell[] | undefined): boolean {
  if (!row) return false;
  const labels: string[] = [];
  for (const cell of row) {
    if (cell === null || cell === undefined || cell === '') continue;
    if (typeof cell !== 'string') return false;
    const label = normalizeInline(cell);
    if (!label) continue;
    if (NUMERIC_RE.test(label) || DATE_RE.test(label)) return false;
    labels.push(label);
  }
  return labels.length > 0 && new Set(labels).size === labels.length;
}

// Numbers as text, e.g. "1 200,50", "-3.5", "25 %", "€ 40".
const NUMERIC_RE = /^[-+]?[\d\s.,]*\d[\d\s.,]*\s*[%€$£]?$|^[€$£]\s*[-+]?[\d\s.,]+$/;
const DATE_RE = /^\d{1,4}[-./]\d{1,2}[-./]\d{1,4}$/;

/** Exported for tests. */
export function cellText(cell: Cell): string {
  if (cell === null || cell === undefined) return '';
  if (typeof cell === 'string') return normalizeInline(cell);
  if (typeof cell === 'number') return formatNumber(cell);
  if (typeof cell === 'boolean') return cell ? 'TRUE' : 'FALSE';
  return formatDate(cell);
}

/** Drops binary floating point noise: 0.1 + 0.2 → "0.3". */
function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  return String(Number(value.toPrecision(15)));
}

/** Dates without a time of day are shown as YYYY-MM-DD. */
function formatDate(value: Date): string {
  if (Number.isNaN(value.getTime())) return '';
  const iso = value.toISOString();
  return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.slice(0, 19).replace('T', ' ');
}

/** 0 → "A", 25 → "Z", 26 → "AA". */
export function columnLetter(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** UTF-8 when valid, otherwise Windows-1252 (what Excel's "CSV" export uses in Finland). */
function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

const DELIMITERS = [',', ';', '\t', '|'] as const;

/**
 * Picks the delimiter that occurs most often (outside quotes) in the first
 * non-empty line. Finnish and Swedish Excel exports use ";" because "," is the
 * decimal separator. Exported for tests.
 */
export function sniffDelimiter(text: string): string {
  const line = text.split(/\r?\n/).find((l) => l.trim()) ?? '';
  const counts = new Map<string, number>(DELIMITERS.map((d) => [d, 0]));
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && counts.has(ch)) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let best: string = ',';
  let bestCount = 0;
  for (const [d, n] of counts) {
    if (n > bestCount) {
      best = d;
      bestCount = n;
    }
  }
  return best;
}
