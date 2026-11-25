import {
  CSV_MIME,
  DOCX_MIME,
  PDF_MIME,
  XLSX_MIME,
  type SupportedMimeType,
} from '@finsmartdoc/core';

/**
 * Decides the file type from its bytes, not the client-sent content type.
 *
 *  - PDF: the "%PDF-" signature.
 *  - DOCX / XLSX: both are ZIP containers. The entry names are stored uncompressed,
 *    so "word/document.xml" or "xl/workbook.xml" tells them apart. A ZIP without
 *    either still counts if its name or declared type says DOCX/XLSX; the parser
 *    rejects anything else later.
 *  - CSV has no signature: it needs a .csv name or a CSV content type, and bytes
 *    that look like text (no NUL bytes, no known binary signature).
 */
export function detectFileType(
  bytes: Uint8Array,
  filename: string,
  declaredMime: string,
): SupportedMimeType | null {
  const name = filename.toLowerCase();
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return PDF_MIME; // "%PDF-"

  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    // "PK\x03\x04"
    const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (buffer.includes('word/document.xml')) return DOCX_MIME;
    if (buffer.includes('xl/workbook.xml')) return XLSX_MIME;
    if (name.endsWith('.docx') || declaredMime === DOCX_MIME) return DOCX_MIME;
    if (name.endsWith('.xlsx') || declaredMime === XLSX_MIME) return XLSX_MIME;
    return null;
  }

  const saysCsv = name.endsWith('.csv') || CSV_DECLARED_TYPES.has(declaredMime);
  if (saysCsv && looksLikeText(bytes)) return CSV_MIME;
  return null;
}

/** Browsers send these for .csv files (Windows maps .csv to Excel's legacy type). */
const CSV_DECLARED_TYPES = new Set(['text/csv', 'application/csv', 'application/vnd.ms-excel']);

/** Text has no NUL bytes; checked on the first 8 KB. */
function looksLikeText(bytes: Uint8Array): boolean {
  if (bytes.byteLength === 0) return false;
  return !bytes.subarray(0, 8192).includes(0);
}

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  return signature.every((b, i) => bytes[i] === b);
}
