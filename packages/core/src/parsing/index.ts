import { parseDocx } from './docx.js';
import { parsePdf } from './pdf.js';
import { parseCsv, parseXlsx } from './sheet.js';
import {
  CSV_MIME,
  DOCX_MIME,
  DocumentParseError,
  PDF_MIME,
  SUPPORTED_MIME_TYPES,
  XLSX_MIME,
  type ParsedDocument,
  type SupportedMimeType,
} from './types.js';

export * from './normalize.js';
export * from './types.js';
export { MAX_SHEET_ROWS } from './sheet.js';
export { parseCsv, parseDocx, parsePdf, parseXlsx };

export function isSupportedMimeType(mime: string): mime is SupportedMimeType {
  return (SUPPORTED_MIME_TYPES as readonly string[]).includes(mime);
}

/** Dispatches on mime type. */
export async function parseDocument(bytes: Uint8Array, mimeType: string): Promise<ParsedDocument> {
  if (mimeType === PDF_MIME) return parsePdf(bytes);
  if (mimeType === DOCX_MIME) return parseDocx(bytes);
  if (mimeType === XLSX_MIME) return parseXlsx(bytes);
  if (mimeType === CSV_MIME) return parseCsv(bytes);
  throw new DocumentParseError(`Unsupported file type: ${mimeType}`);
}
