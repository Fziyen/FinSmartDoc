/**
 * Generates the PDF and DOCX test fixtures in packages/core/test/fixtures.
 * All content is invented. Run with `pnpm fixtures`; the outputs are committed,
 * so tests do not depend on this script.
 *
 * PDF conventions used by the generator:
 *  - a page is a list of paragraphs; paragraphs are word-wrapped
 *  - a literal "\n" inside a paragraph forces a line break (used to test
 *    line-end hyphen handling, e.g. "tieto-\njärjestelmän")
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  makeDocx,
  makePdf,
  type DocxBlock,
  type PdfPage,
} from '../packages/eval/src/corpus/builders.js';

const OUT_DIR = fileURLToPath(new URL('../packages/core/test/fixtures/', import.meta.url));
const laskuFi: PdfPage[] = [
  [
    'LASKU',
    'Laskun numero: 2026-0142. Laskun päivämäärä: 14.11.2026. Eräpäivä: 14.12.2026.',
    'Myyjä: Esimerkki Ohjelmistot Oy, Y-tunnus 1234567-8, Hämeenkatu 10, 33100 Tampere.',
    'Ostaja: Kuvitteellinen Kauppa Oy, Y-tunnus 7654321-0, Aleksanterinkatu 5, 00100 Helsinki.',
    'Laskutettavat palvelut: Pilvipalvelun ylläpito marraskuu 2026, 1 kk, 3 200,00 €. Käyttäjätuki, 16 h á 110,00 €, 1 760,00 €.',
    'Veroton yhteensä 4 960,00 €. Arvonlisävero 25,5 % 1 264,80 €. Maksettava yhteensä 6 224,80 €.',
  ],
  [
    'Maksuehdot',
    'Maksuaika on 30 päivää netto laskun päivämäärästä. Viivästyneestä maksusta peritään korkolain mukainen viivästyskorko. Ensimmäisestä maksumuistutuksesta veloitetaan 5,00 euron huomautusmaksu.',
    'Pyydämme käyttämään maksaessa viitenumeroa 2026 0142 7. Huomautukset laskusta on tehtävä kahdeksan päivän kuluessa laskun vastaanottamisesta.',
    'Palvelu toimitetaan asiakkaan tieto-\njärjestelmän kautta, ja palvelin sijaitsee EU-\nmaiden alueella. Asiakkaan keski-\nikä ei vaikuta hinnoitteluun.',
  ],
];

const contractEn: PdfPage[] = [
  [
    'SERVICE AGREEMENT',
    'This Service Agreement is made on 1 October 2026 between Example Software Ltd ("Provider") and Fictional Retail Ltd ("Customer").',
    "1. Scope. The Provider shall operate and maintain the Customer's document management platform, including hosting, backups, security updates and second-line support.",
    "2. Term. The agreement enters into force on signature and remains in force for an initial period of twenty-four (24) months. Thereafter it continues until terminated by either party with three (3) months' written notice.",
  ],
  [
    '3. Service levels. The Provider guarantees a monthly availability of 99.5 percent for the production environment, excluding scheduled maintenance announced at least five business days in advance.',
    'If monthly availability falls below the guaranteed level, the Customer is entitled to a service credit of five percent of the monthly fee for each started half percentage point below the guaranteed level. Service credits are capped at fifty percent of the monthly fee.',
    'Incidents are classified into three priority levels. Priority 1 incidents prevent use of the service for all users; the Provider shall respond within one hour and work continuously until the service is restored. Priority 2 incidents materially degrade the service; the response time is four business hours. Priority 3 incidents are minor defects or questions; the response time is two business days.',
    'The Provider shall deliver a monthly service report describing availability, incidents, changes and capacity. The parties shall hold a service review meeting at least once per quarter to discuss the report and planned improvements.',
    'Backups are taken daily and retained for thirty days. Restore tests are performed at least twice a year and their results are included in the service report.',
  ],
  [
    '4. Fees and payment. The monthly fee is EUR 3,200 excluding VAT. Support work beyond the included ten hours per month is invoiced at EUR 110 per hour. Invoices are payable within thirty (30) days net.',
    '5. Data protection. The Provider processes personal data only on documented instructions from the Customer and stores all data within the European Economic Area.',
    '6. Governing law. This agreement is governed by the laws of Finland. Disputes shall be settled in the District Court of Helsinki.',
  ],
];

const mixedEnFi: PdfPage[] = [
  [
    'Project status report, November 2026',
    'The migration of the invoicing system is on schedule. All customer records have been moved to the new database, and the remaining work concerns reporting and user training.',
  ],
  [
    'Projektin tilannekatsaus, marraskuu 2026',
    'Laskutusjärjestelmän siirto etenee aikataulussa. Kaikki asiakastiedot on siirretty uuteen tietokantaan, ja jäljellä oleva työ koskee raportointia ja käyttäjäkoulutusta.',
  ],
  [], // blank page: simulates a scanned page without a text layer
];

// ---------------------------------------------------------------------------
// DOCX
// ---------------------------------------------------------------------------

const h = (level: 1 | 2, text: string): DocxBlock => (level === 1 ? { h1: text } : { h2: text });
const p = (text: string): DocxBlock => ({ p: text });
const bullet = (text: string): DocxBlock => ({ bullets: [text] });
const table = (rows: string[][]): DocxBlock => ({ table: rows });

const sopimusFi: DocxBlock[] = [
  p('PALVELUSOPIMUS – Esimerkki Ohjelmistot Oy ja Kuvitteellinen Kauppa Oy'),
  h(1, '1 Sopimuksen osapuolet'),
  p(
    'Palveluntarjoaja on Esimerkki Ohjelmistot Oy (Y-tunnus 1234567-8). Asiakas on Kuvitteellinen Kauppa Oy (Y-tunnus 7654321-0).',
  ),
  p('Sopimus tulee voimaan, kun molemmat osapuolet ovat allekirjoittaneet sen.'),
  h(1, '2 Palvelun kuvaus'),
  p(
    'Palveluntarjoaja ylläpitää asiakkaan asiakirjanhallintajärjestelmää ja vastaa sen tietoturvasta.',
  ),
  h(2, '2.1 Ylläpito'),
  p('Ylläpitoon sisältyvät seuraavat tehtävät:'),
  bullet('päivittäiset varmuuskopiot ja niiden säilytys 30 päivän ajan'),
  bullet('tietoturvapäivitysten asentaminen kuukausittain'),
  bullet('järjestelmän käytettävyyden valvonta ympäri vuorokauden'),
  h(2, '2.2 Käyttäjätuki'),
  p(
    'Käyttäjätuki on avoinna arkipäivisin kello 8–16. Kiireelliset häiriöt käsitellään tunnin kuluessa ilmoituksesta.',
  ),
  h(1, '3 Maksuehdot'),
  h(2, '3.1 Hinnoittelu'),
  p('Palvelun hinnat ilman arvonlisäveroa:'),
  table([
    ['Palvelu', 'Hinta'],
    ['Ylläpito', '3 200 € / kk'],
    ['Lisätuki', '110 € / h'],
  ]),
  h(2, '3.2 Viivästyskorko'),
  p(
    'Maksuaika on 30 päivää netto. Viivästyneestä maksusta peritään korkolain mukainen viivästyskorko.',
  ),
  p('Ensimmäisestä maksumuistutuksesta veloitetaan 5 euron huomautusmaksu.'),
];

const longParagraph = (topic: string, n: number) =>
  Array.from(
    { length: n },
    (_, i) =>
      `${topic} requirement ${i + 1}: the component shall log every request with a correlation identifier, expose health metrics, and degrade gracefully when a downstream dependency is unavailable.`,
  ).join(' ');

const techSpecEn: DocxBlock[] = [
  p('Technical Specification: Document Ingestion Service'),
  h(1, '1 Overview'),
  p(
    'The ingestion service accepts PDF and DOCX files, extracts their text, splits it into chunks and stores embeddings for retrieval.',
  ),
  h(1, '2 Architecture'),
  h(2, '2.1 Components'),
  bullet('API gateway for uploads'),
  bullet('Job queue backed by PostgreSQL'),
  bullet('Worker processes for parsing and embedding'),
  h(2, '2.2 Non-functional requirements'),
  p(longParagraph('Reliability', 6)),
  p(longParagraph('Observability', 6)),
  p(longParagraph('Security', 6)),
  h(1, '3 Interfaces'),
  p('Uploads use multipart HTTP requests. Status is polled with GET /documents/{id}.'),
];

// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  await mkdir(OUT_DIR, { recursive: true });
  const outputs: [string, Promise<Uint8Array>][] = [
    ['lasku_fi.pdf', makePdf('Lasku 2026-0142', laskuFi)],
    ['contract_en.pdf', makePdf('Service Agreement', contractEn)],
    ['mixed_en_fi.pdf', makePdf('Status report', mixedEnFi)],
    ['sopimus_fi.docx', makeDocx('Palvelusopimus', sopimusFi)],
    ['tech_spec_en.docx', makeDocx('Technical Specification', techSpecEn)],
  ];
  for (const [name, bytes] of outputs) {
    await writeFile(`${OUT_DIR}${name}`, await bytes);
    console.log(`wrote ${name}`);
  }
}

await main();
