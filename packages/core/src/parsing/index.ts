import { parseDocx } from './docx.js';
import { parsePdf } from './pdf.js';
import { DOCX_MIME, DocumentParseError, PDF_MIME, type ParsedDocument } from './types.js';

export * from './normalize.js';
export * from './types.js';
export { parseDocx, parsePdf };

export function isSupportedMimeType(mime: string): mime is typeof PDF_MIME | typeof DOCX_MIME {
  return mime === PDF_MIME || mime === DOCX_MIME;
}

/** Dispatches on mime type. */
export async function parseDocument(bytes: Uint8Array, mimeType: string): Promise<ParsedDocument> {
  if (mimeType === PDF_MIME) return parsePdf(bytes);
  if (mimeType === DOCX_MIME) return parseDocx(bytes);
  throw new DocumentParseError(`Unsupported file type: ${mimeType}`);
}
