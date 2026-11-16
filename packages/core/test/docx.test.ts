import { describe, expect, it } from 'vitest';
import { htmlToSections, parseDocx } from '../src/parsing/docx.js';
import { DocumentParseError, type ParsedUnit } from '../src/parsing/types.js';
import { FIXTURES, loadFixture } from './helpers.js';

type SectionUnit = Extract<ParsedUnit, { kind: 'section' }>;

async function sections(name: string): Promise<SectionUnit[]> {
  const doc = await parseDocx(await loadFixture(name));
  return doc.units.filter((u): u is SectionUnit => u.kind === 'section');
}

describe('parseDocx', () => {
  it('splits the document into sections at headings with full heading paths', async () => {
    const units = await sections(FIXTURES.sopimusFiDocx);
    expect(units.map((u) => u.headingPath)).toEqual([
      [],
      ['1 Sopimuksen osapuolet'],
      ['2 Palvelun kuvaus'],
      ['2 Palvelun kuvaus', '2.1 Ylläpito'],
      ['2 Palvelun kuvaus', '2.2 Käyttäjätuki'],
      // "3 Maksuehdot" has no own text, so it only appears in the paths below.
      ['3 Maksuehdot', '3.1 Hinnoittelu'],
      ['3 Maksuehdot', '3.2 Viivästyskorko'],
    ]);
    expect(units.map((u) => u.ordinal)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('records paragraph offsets that point at each paragraph', async () => {
    const units = await sections(FIXTURES.sopimusFiDocx);
    const viivastys = units[6] as SectionUnit;
    expect(viivastys.paragraphOffsets).toHaveLength(2);
    const [, second = 0] = viivastys.paragraphOffsets;
    expect(viivastys.text.slice(second)).toBe(
      'Ensimmäisestä maksumuistutuksesta veloitetaan 5 euron huomautusmaksu.',
    );
  });

  it('turns list items into paragraphs', async () => {
    const units = await sections(FIXTURES.sopimusFiDocx);
    expect((units[3] as SectionUnit).text.split('\n\n')).toEqual([
      'Ylläpitoon sisältyvät seuraavat tehtävät:',
      'päivittäiset varmuuskopiot ja niiden säilytys 30 päivän ajan',
      'tietoturvapäivitysten asentaminen kuukausittain',
      'järjestelmän käytettävyyden valvonta ympäri vuorokauden',
    ]);
  });

  it('turns each table row into one paragraph with " | " between cells', async () => {
    const units = await sections(FIXTURES.sopimusFiDocx);
    expect((units[5] as SectionUnit).text.split('\n\n')).toEqual([
      'Palvelun hinnat ilman arvonlisäveroa:',
      'Palvelu | Hinta',
      'Ylläpito | 3 200 € / kk',
      'Lisätuki | 110 € / h',
    ]);
  });

  it('parses an English document', async () => {
    const units = await sections(FIXTURES.techSpecEnDocx);
    expect(units.at(-1)?.headingPath).toEqual(['3 Interfaces']);
    expect(units.at(-1)?.text).toBe(
      'Uploads use multipart HTTP requests. Status is polled with GET /documents/{id}.',
    );
  });

  it('rejects bytes that are not a DOCX', async () => {
    await expect(parseDocx(new TextEncoder().encode('not a docx'))).rejects.toBeInstanceOf(
      DocumentParseError,
    );
  });
});

describe('htmlToSections', () => {
  it('handles nested lists, inline tags, line breaks and entities', () => {
    const html =
      '<h1>A &amp; B</h1><ul><li>parent<ul><li>child <strong>bold</strong></li></ul></li></ul>' +
      '<p>line one<br />line two &lt;3 &#228;&#x00F6;</p>';
    expect(htmlToSections(html)).toEqual([
      { headingPath: [], paragraphs: [] },
      {
        headingPath: ['A & B'],
        paragraphs: ['parent', 'child bold', 'line one line two <3 äö'],
      },
    ]);
  });

  it('resets deeper heading levels when a higher level heading starts', () => {
    const html = '<h1>1</h1><h2>1.1</h2><h3>1.1.1</h3><p>x</p><h2>1.2</h2><p>y</p>';
    const result = htmlToSections(html).filter((s) => s.paragraphs.length > 0);
    expect(result.map((s) => s.headingPath)).toEqual([
      ['1', '1.1', '1.1.1'],
      ['1', '1.2'],
    ]);
  });
});
