/**
 * Output of the parsers: an ordered list of citable units.
 * A unit is a PDF page, a DOCX section or a spreadsheet sheet (XLSX, CSV);
 * chunk offsets point into `unit.text`.
 */
export type ParsedUnit =
  | {
      kind: 'page';
      ordinal: number;
      /** 1-based. */
      pageNumber: number;
      /** Normalized text. Paragraphs separated by "\n\n". */
      text: string;
    }
  | {
      kind: 'section';
      ordinal: number;
      /** Heading stack, outermost first. Empty for content before the first heading. */
      headingPath: string[];
      /** Normalized text. Paragraphs separated by "\n\n". */
      text: string;
      /** Start offset of each paragraph in `text` (paragraph index = array index). */
      paragraphOffsets: number[];
    }
  | {
      kind: 'sheet';
      ordinal: number;
      /** XLSX sheet name; null for CSV, which has a single unnamed sheet. */
      sheetName: string | null;
      /** Column labels: the header row, or column letters (A, B, …) when there is none. */
      columns: string[];
      /**
       * One line per non-empty data row, separated by "\n". Every line repeats the
       * column labels ("Customer: Acme Oy | Amount: 120"), so any run of rows can be
       * read, searched and cited on its own.
       */
      text: string;
      /** Start offset of each row line in `text`. */
      rowOffsets: number[];
      /** 1-based spreadsheet row number of each line, as Excel shows it. */
      rowNumbers: number[];
      /** Cell values of each line, aligned with `columns`. Used by the table viewer. */
      rows: string[][];
    };

export interface ParsedDocument {
  units: ParsedUnit[];
  /** PDF only. */
  pageCount?: number;
  /** Non-fatal problems, e.g. pages without a text layer. */
  warnings: string[];
}

export const PDF_MIME = 'application/pdf';
export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const CSV_MIME = 'text/csv';
export const SUPPORTED_MIME_TYPES = [PDF_MIME, DOCX_MIME, XLSX_MIME, CSV_MIME] as const;
export type SupportedMimeType = (typeof SUPPORTED_MIME_TYPES)[number];

export class DocumentParseError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'DocumentParseError';
  }
}

export const PARAGRAPH_SEPARATOR = '\n\n';
/** Separates the row lines of a sheet unit. */
export const ROW_SEPARATOR = '\n';
