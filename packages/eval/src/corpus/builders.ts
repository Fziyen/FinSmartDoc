/**
 * Deterministic PDF, DOCX, XLSX and CSV builders for test fixtures and the eval corpus.
 *
 * PDF: a page is a list of paragraphs; paragraphs are word-wrapped. A literal "\n"
 * inside a paragraph forces a line break (used to test line-end hyphen handling).
 * An empty page simulates a scanned page without a text layer.
 */
import {
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  WidthType,
} from 'docx';
import { PDFDocument, StandardFonts, type PDFFont } from 'pdf-lib';
import writeXlsxFile, { type Row as XlsxRow } from 'write-excel-file/node';

const FIXED_DATE = new Date('2026-01-01T00:00:00Z');
const PAGE = { width: 595, height: 842, margin: 64 };
const FONT_SIZE = 11;
const LINE_HEIGHT = 14;
const PARAGRAPH_GAP = 10;

export type PdfPage = string[];

export type DocxBlock =
  | { p: string }
  | { h1: string }
  | { h2: string }
  | { h3: string }
  | { bullets: string[] }
  | { table: string[][] };

function wrap(text: string, font: PDFFont, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const forced of text.split('\n')) {
    let line = '';
    for (const word of forced.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, FONT_SIZE) > maxWidth && line) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

export async function makePdf(title: string, pages: readonly PdfPage[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  pdf.setProducer('finsmartdoc make-fixtures');
  pdf.setCreator('finsmartdoc make-fixtures');
  pdf.setCreationDate(FIXED_DATE);
  pdf.setModificationDate(FIXED_DATE);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const maxWidth = PAGE.width - 2 * PAGE.margin;

  for (const paragraphs of pages) {
    const page = pdf.addPage([PAGE.width, PAGE.height]);
    let y = PAGE.height - PAGE.margin;
    for (const paragraph of paragraphs) {
      for (const line of wrap(paragraph, font, maxWidth)) {
        if (y < PAGE.margin) throw new Error(`Page overflow in "${title}"; split the page`);
        page.drawText(line, { x: PAGE.margin, y, size: FONT_SIZE, font });
        y -= LINE_HEIGHT;
      }
      y -= PARAGRAPH_GAP;
    }
  }
  return pdf.save({ useObjectStreams: false });
}

function paragraph(text: string): Paragraph {
  return new Paragraph({ text });
}

function toDocxChildren(blocks: readonly DocxBlock[]): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  for (const block of blocks) {
    if ('p' in block) out.push(paragraph(block.p));
    else if ('h1' in block)
      out.push(new Paragraph({ text: block.h1, heading: HeadingLevel.HEADING_1 }));
    else if ('h2' in block)
      out.push(new Paragraph({ text: block.h2, heading: HeadingLevel.HEADING_2 }));
    else if ('h3' in block)
      out.push(new Paragraph({ text: block.h3, heading: HeadingLevel.HEADING_3 }));
    else if ('bullets' in block) {
      for (const item of block.bullets)
        out.push(new Paragraph({ text: item, bullet: { level: 0 } }));
    } else {
      out.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: block.table.map(
            (cells) =>
              new TableRow({
                children: cells.map((c) => new TableCell({ children: [paragraph(c)] })),
              }),
          ),
        }),
      );
    }
  }
  return out;
}

export async function makeDocx(title: string, blocks: readonly DocxBlock[]): Promise<Uint8Array> {
  const doc = new Document({
    title,
    creator: 'finsmartdoc make-fixtures',
    sections: [{ children: toDocxChildren(blocks) }],
  });
  return new Uint8Array(await Packer.toBuffer(doc));
}

// ---------------------------------------------------------------------------
// Spreadsheets
// ---------------------------------------------------------------------------

export type SheetCell = string | number | boolean | Date | null;

export interface SheetSpec {
  name: string;
  /** Row i is spreadsheet row i + 1; null cells and empty rows are kept as gaps. */
  rows: readonly (readonly SheetCell[])[];
}

/** XLSX with one worksheet per spec. Dates are written as real date cells. */
export async function makeXlsx(sheets: readonly SheetSpec[]): Promise<Uint8Array> {
  const buffer = await writeXlsxFile(
    sheets.map((sheet) => ({
      sheet: sheet.name,
      // write-excel-file needs at least one cell per row and per sheet.
      data: (sheet.rows.length > 0 ? sheet.rows : [[]]).map((row): XlsxRow =>
        row.length > 0
          ? row.map((cell) => (cell instanceof Date ? { value: cell, format: 'yyyy-mm-dd' } : cell))
          : [null],
      ),
    })),
  ).toBuffer();
  return new Uint8Array(buffer);
}

/** RFC 4180 CSV (CRLF line ends, quotes only where needed), UTF-8 without BOM. */
export function makeCsv(rows: readonly (readonly string[])[], delimiter = ','): Uint8Array {
  const quote = (value: string) =>
    value.includes(delimiter) || /["\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  const text = rows.map((row) => row.map(quote).join(delimiter)).join('\r\n') + '\r\n';
  return new TextEncoder().encode(text);
}
