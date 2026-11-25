import type { SheetTable } from './types';

/** How a table row relates to a citation: holds the quote, is in the cited chunk, or neither. */
export type RowMark = 'quote' | 'chunk' | null;

type Range = { charStart: number; charEnd: number };

/**
 * Marks the rows of a sheet that a citation covers. Each row is one line of the unit
 * text (starting at `rowOffsets[i]`, lines separated by a single "\n"), so the
 * chunk and quote offsets map to rows by overlap.
 */
export function rowMarks(
  table: SheetTable,
  textLength: number,
  chunk: Range | null,
  quote: Range | null,
): RowMark[] {
  return table.rowOffsets.map((start, i) => {
    const next = table.rowOffsets[i + 1];
    const end = next === undefined ? textLength : next - 1;
    if (quote && overlaps(start, end, quote)) return 'quote';
    if (chunk && overlaps(start, end, chunk)) return 'chunk';
    return null;
  });
}

function overlaps(start: number, end: number, r: Range): boolean {
  return start < r.charEnd && r.charStart < end;
}
