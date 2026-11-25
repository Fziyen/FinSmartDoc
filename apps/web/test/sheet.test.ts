import { describe, expect, it } from 'vitest';
import { rowMarks } from '../lib/sheet';
import type { SheetTable } from '../lib/types';

// Three rows: "A: 1" [0, 4), "A: 2" [5, 9), "A: 3" [10, 14).
const table: SheetTable = {
  name: 'S',
  columns: ['A'],
  rowNumbers: [2, 3, 5],
  rowOffsets: [0, 5, 10],
  rows: [['1'], ['2'], ['3']],
};

describe('rowMarks', () => {
  it('marks the rows of the chunk, and the quote rows above that', () => {
    expect(
      rowMarks(table, 14, { charStart: 5, charEnd: 14 }, { charStart: 10, charEnd: 14 }),
    ).toEqual([null, 'chunk', 'quote']);
  });

  it('treats the line break between rows as belonging to neither', () => {
    expect(rowMarks(table, 14, { charStart: 4, charEnd: 5 }, null)).toEqual([null, null, null]);
    expect(rowMarks(table, 14, { charStart: 3, charEnd: 6 }, null)).toEqual([
      'chunk',
      'chunk',
      null,
    ]);
  });

  it('marks nothing without a citation', () => {
    expect(rowMarks(table, 14, null, null)).toEqual([null, null, null]);
  });
});
