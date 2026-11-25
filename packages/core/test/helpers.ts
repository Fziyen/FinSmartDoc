import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { CSV_MIME, DOCX_MIME, PDF_MIME, XLSX_MIME } from '../src/parsing/types.js';

export const FIXTURES = {
  laskuFiPdf: 'lasku_fi.pdf',
  contractEnPdf: 'contract_en.pdf',
  mixedPdf: 'mixed_en_fi.pdf',
  sopimusFiDocx: 'sopimus_fi.docx',
  techSpecEnDocx: 'tech_spec_en.docx',
  fakturaSvPdf: 'faktura_sv.pdf',
  avtalSvDocx: 'avtal_sv.docx',
  laskutFiXlsx: 'laskut_fi.xlsx',
  budgetEnCsv: 'budget_en.csv',
  kostnaderSvCsv: 'kostnader_sv.csv',
} as const;

export const ALL_FIXTURES = Object.values(FIXTURES);

export async function loadFixture(name: string): Promise<Uint8Array> {
  const buffer = await readFile(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)));
  return new Uint8Array(buffer);
}

export function mimeFor(name: string): string {
  if (name.endsWith('.pdf')) return PDF_MIME;
  if (name.endsWith('.xlsx')) return XLSX_MIME;
  if (name.endsWith('.csv')) return CSV_MIME;
  return DOCX_MIME;
}
