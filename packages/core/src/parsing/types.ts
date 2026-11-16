/**
 * Output of the parsers: an ordered list of citable units.
 * A unit is a PDF page or a DOCX section; chunk offsets point into `unit.text`.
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
export type SupportedMimeType = typeof PDF_MIME | typeof DOCX_MIME;

export class DocumentParseError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'DocumentParseError';
  }
}

export const PARAGRAPH_SEPARATOR = '\n\n';
