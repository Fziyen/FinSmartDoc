import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { DOCX_MIME, PDF_MIME } from '../src/parsing/types.js';

export const FIXTURES = {
  laskuFiPdf: 'lasku_fi.pdf',
  contractEnPdf: 'contract_en.pdf',
  mixedPdf: 'mixed_en_fi.pdf',
  sopimusFiDocx: 'sopimus_fi.docx',
  techSpecEnDocx: 'tech_spec_en.docx',
  fakturaSvPdf: 'faktura_sv.pdf',
  avtalSvDocx: 'avtal_sv.docx',
} as const;

export const ALL_FIXTURES = Object.values(FIXTURES);

export async function loadFixture(name: string): Promise<Uint8Array> {
  const buffer = await readFile(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)));
  return new Uint8Array(buffer);
}

export function mimeFor(name: string): string {
  return name.endsWith('.pdf') ? PDF_MIME : DOCX_MIME;
}
