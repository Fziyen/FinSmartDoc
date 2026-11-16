import { describe, expect, it } from 'vitest';
import { parsePdf } from '../src/parsing/pdf.js';
import { DocumentParseError } from '../src/parsing/types.js';
import { FIXTURES, loadFixture } from './helpers.js';

describe('parsePdf', () => {
  it('extracts one unit per page with 1-based page numbers', async () => {
    const doc = await parsePdf(await loadFixture(FIXTURES.contractEnPdf));
    expect(doc.pageCount).toBe(3);
    expect(doc.units.map((u) => (u.kind === 'page' ? u.pageNumber : null))).toEqual([1, 2, 3]);
    expect(doc.units.map((u) => u.ordinal)).toEqual([0, 1, 2]);
    expect(doc.warnings).toEqual([]);
  });

  it('keeps Finnish characters and the euro sign intact', async () => {
    const doc = await parsePdf(await loadFixture(FIXTURES.laskuFiPdf));
    const page1 = doc.units[0]?.text ?? '';
    expect(page1).toContain('Laskun päivämäärä: 14.11.2026. Eräpäivä: 14.12.2026.');
    expect(page1).toContain('Hämeenkatu 10, 33100 Tampere');
    expect(page1).toContain('Maksettava yhteensä 6 224,80 €.');
  });

  it('puts content on the right page', async () => {
    const doc = await parsePdf(await loadFixture(FIXTURES.laskuFiPdf));
    expect(doc.units[0]?.text).not.toContain('Maksuehdot');
    expect(doc.units[1]?.text.startsWith('Maksuehdot')).toBe(true);
  });

  it('separates paragraphs with a blank line and joins wrapped lines', async () => {
    const doc = await parsePdf(await loadFixture(FIXTURES.contractEnPdf));
    const page2 = doc.units[1]?.text ?? '';
    const paragraphs = page2.split('\n\n');
    expect(paragraphs).toHaveLength(5);
    // A long, wrapped paragraph comes back as one line.
    expect(paragraphs[2]).toMatch(
      /^Incidents are classified into three priority levels\..*business days\.$/,
    );
    expect(paragraphs[2]).not.toContain('\n');
  });

  it('handles line-end hyphens conservatively', async () => {
    const doc = await parsePdf(await loadFixture(FIXTURES.laskuFiPdf));
    const page2 = doc.units[1]?.text ?? '';
    expect(page2).toContain('asiakkaan tietojärjestelmän kautta');
    expect(page2).toContain('EU-maiden alueella');
    expect(page2).toContain('keski-ikä');
  });

  it('keeps blank (scanned) pages as empty units and warns', async () => {
    const doc = await parsePdf(await loadFixture(FIXTURES.mixedPdf));
    expect(doc.units).toHaveLength(3);
    expect(doc.units[2]?.text).toBe('');
    expect(doc.warnings).toEqual(['Page 3 has no extractable text (scanned image?)']);
  });

  it('rejects bytes that are not a PDF', async () => {
    await expect(parsePdf(new TextEncoder().encode('not a pdf'))).rejects.toBeInstanceOf(
      DocumentParseError,
    );
  });
});
