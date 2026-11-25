import { documentUnits } from '@finsmartdoc/db';
import { z } from 'zod';

/** Table data of a sheet unit (XLSX sheet or CSV), for the table viewer. */
export const SheetSchema = z.object({
  /** XLSX sheet name; null for CSV. */
  name: z.string().nullable(),
  columns: z.array(z.string()),
  /** Spreadsheet row number (1-based) of each row. */
  rowNumbers: z.array(z.number()),
  /** Start offset of each row's line in the unit text, to map highlights to rows. */
  rowOffsets: z.array(z.number()),
  /** Cell values per row, aligned with `columns`. */
  rows: z.array(z.array(z.string())),
});
export type Sheet = z.infer<typeof SheetSchema>;

/** Columns to select alongside a unit so `toSheet` can build its table. */
export const sheetColumns = {
  kind: documentUnits.kind,
  sheetName: documentUnits.sheetName,
  sheetColumns: documentUnits.sheetColumns,
  rowNumbers: documentUnits.rowNumbers,
  paragraphOffsets: documentUnits.paragraphOffsets,
  sheetCells: documentUnits.sheetCells,
};

interface SheetColumnValues {
  kind: 'page' | 'section' | 'sheet';
  sheetName: string | null;
  sheetColumns: string[] | null;
  rowNumbers: number[] | null;
  paragraphOffsets: number[] | null;
  sheetCells: string[][] | null;
}

/** The sheet table for a sheet unit, null for pages and sections. */
export function toSheet(unit: SheetColumnValues): Sheet | null {
  if (unit.kind !== 'sheet') return null;
  return {
    name: unit.sheetName,
    columns: unit.sheetColumns ?? [],
    rowNumbers: unit.rowNumbers ?? [],
    rowOffsets: unit.paragraphOffsets ?? [],
    rows: unit.sheetCells ?? [],
  };
}
