import { DOCX_MIME, PDF_MIME, type SupportedMimeType } from '@finsmartdoc/core';

/**
 * Decides the file type from its bytes (magic numbers), not the client-sent
 * content type. DOCX is a ZIP container, so the ZIP signature plus a .docx
 * name or DOCX content type is required; the parser rejects anything else later.
 */
export function detectFileType(
  bytes: Uint8Array,
  filename: string,
  declaredMime: string,
): SupportedMimeType | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return PDF_MIME; // "%PDF-"
  const isZip = startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]); // "PK\x03\x04"
  if (isZip && (filename.toLowerCase().endsWith('.docx') || declaredMime === DOCX_MIME)) {
    return DOCX_MIME;
  }
  return null;
}

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  return signature.every((b, i) => bytes[i] === b);
}
