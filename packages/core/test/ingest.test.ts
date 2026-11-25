import {
  EMBEDDING_DIMENSIONS,
  asc,
  eq,
  chunkEmbeddings,
  chunks,
  documentUnits,
  documents,
  ingestionRuns,
} from '@finsmartdoc/db';
import { startTestDatabase, type TestDatabase } from '@finsmartdoc/db/testing';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_CHUNKING_OPTIONS } from '../src/chunking/chunker.js';
import { FakeEmbeddingProvider } from '../src/embedding/fake.js';
import { EmbeddingError, type EmbeddingProvider } from '../src/embedding/provider.js';
import { ingestDocument, type BlobReader, type IngestOptions } from '../src/pipeline/ingest.js';
import { FIXTURES, loadFixture, mimeFor } from './helpers.js';

let tdb: TestDatabase;
const blobs = new Map<string, Uint8Array>();
const storage: BlobReader = {
  get: (key) => {
    const b = blobs.get(key);
    return b ? Promise.resolve(b) : Promise.reject(new Error(`missing blob ${key}`));
  },
};
const embedder = new FakeEmbeddingProvider({ dimensions: EMBEDDING_DIMENSIONS });
const options: IngestOptions = { chunking: DEFAULT_CHUNKING_OPTIONS, contextHeader: true };

beforeAll(async () => {
  tdb = await startTestDatabase();
});
afterAll(async () => {
  await tdb.stop();
});
beforeEach(async () => {
  await tdb.truncate();
  blobs.clear();
});

async function createDocument(fixture: string, bytes?: Uint8Array): Promise<string> {
  const key = `test/${fixture}-${Math.random()}`;
  blobs.set(key, bytes ?? (await loadFixture(fixture)));
  const [row] = await tdb.db
    .insert(documents)
    .values({
      ownerId: 'alice',
      title: fixture,
      filename: fixture,
      mimeType: mimeFor(fixture),
      sizeBytes: blobs.get(key)?.byteLength ?? 0,
      sha256: key,
      storageKey: key,
    })
    .returning({ id: documents.id });
  if (!row) throw new Error('insert failed');
  return row.id;
}

const deps = () => ({ db: tdb.db, storage, embedder });

describe('ingestDocument', () => {
  it('parses, chunks, embeds and stores a Finnish PDF', async () => {
    const id = await createDocument(FIXTURES.laskuFiPdf);
    const outcome = await ingestDocument(deps(), id, options);
    expect(outcome).toMatchObject({ status: 'succeeded', unitCount: 2, chunkCount: 2 });

    const [doc] = await tdb.db.select().from(documents).where(eq(documents.id, id));
    expect(doc).toMatchObject({ status: 'ready', language: 'fi', pageCount: 2, error: null });
    expect(doc?.processedAt).toBeInstanceOf(Date);

    const units = await tdb.db
      .select()
      .from(documentUnits)
      .where(eq(documentUnits.documentId, id))
      .orderBy(asc(documentUnits.ordinal));
    expect(units.map((u) => u.pageNumber)).toEqual([1, 2]);

    const rows = await tdb.db.select().from(chunks).where(eq(chunks.documentId, id));
    for (const c of rows) {
      const unit = units.find((u) => u.id === c.unitId);
      expect(unit?.text.slice(c.charStart, c.charEnd)).toBe(c.content);
      expect(c.tsConfig).toBe('finnish');
    }
    const embeddings = await tdb.db.select().from(chunkEmbeddings);
    expect(embeddings).toHaveLength(rows.length);
    expect(embeddings[0]?.model).toBe(embedder.model);
  });

  it('stores DOCX sections with heading paths and paragraph offsets', async () => {
    const id = await createDocument(FIXTURES.sopimusFiDocx);
    await ingestDocument(deps(), id, options);
    const units = await tdb.db
      .select()
      .from(documentUnits)
      .where(eq(documentUnits.documentId, id))
      .orderBy(asc(documentUnits.ordinal));
    expect(units.at(-1)).toMatchObject({
      kind: 'section',
      pageNumber: null,
      headingPath: ['3 Maksuehdot', '3.2 Viivästyskorko'],
      paragraphOffsets: [0, 99],
    });
    const [last] = await tdb.db
      .select()
      .from(chunks)
      .where(eq(chunks.unitId, units.at(-1)?.id ?? ''));
    expect(last).toMatchObject({
      sectionHeading: '3.2 Viivästyskorko',
      paragraphStart: 0,
      paragraphEnd: 1,
    });
  });

  it('stores XLSX sheets with row numbers, cells and row-range chunks', async () => {
    const id = await createDocument(FIXTURES.laskutFiXlsx);
    const outcome = await ingestDocument(deps(), id, options);
    expect(outcome).toMatchObject({ status: 'succeeded', unitCount: 2 });
    const units = await tdb.db
      .select()
      .from(documentUnits)
      .where(eq(documentUnits.documentId, id))
      .orderBy(asc(documentUnits.ordinal));
    expect(units.map((u) => [u.kind, u.sheetName, u.pageNumber])).toEqual([
      ['sheet', 'Laskut', null],
      ['sheet', 'Yhteystiedot', null],
    ]);
    const [laskut] = units;
    expect(laskut?.sheetColumns).toEqual([
      'Laskunumero',
      'Asiakas',
      'Summa (€)',
      'Eräpäivä',
      'Maksettu',
    ]);
    expect(laskut?.rowNumbers?.length).toBe(laskut?.sheetCells?.length);
    expect(laskut?.paragraphOffsets?.length).toBe(laskut?.rowNumbers?.length);

    const rows = await tdb.db
      .select()
      .from(chunks)
      .where(eq(chunks.documentId, id))
      .orderBy(asc(chunks.chunkIndex));
    for (const c of rows) {
      const unit = units.find((u) => u.id === c.unitId);
      expect(unit?.text.slice(c.charStart, c.charEnd)).toBe(c.content);
      expect(c.sheetName).toBe(unit?.sheetName);
      expect(c.rowStart).toBeTypeOf('number');
      expect(c.rowEnd).toBeGreaterThanOrEqual(c.rowStart ?? Infinity);
    }
    expect(rows[0]).toMatchObject({ rowStart: 2, tsConfig: 'finnish' });
  });

  it('stores a CSV as one unnamed sheet', async () => {
    const id = await createDocument(FIXTURES.budgetEnCsv);
    await ingestDocument(deps(), id, options);
    const units = await tdb.db.select().from(documentUnits).where(eq(documentUnits.documentId, id));
    expect(units).toHaveLength(1);
    expect(units[0]).toMatchObject({ kind: 'sheet', sheetName: null, rowNumbers: [2, 3, 4, 5, 6] });
    const [doc] = await tdb.db.select().from(documents).where(eq(documents.id, id));
    expect(doc).toMatchObject({ status: 'ready', language: 'en', pageCount: null });
  });

  it('records per-stage timings and token usage in ingestion_runs', async () => {
    const id = await createDocument(FIXTURES.contractEnPdf);
    const outcome = await ingestDocument(deps(), id, options);
    const [run] = await tdb.db
      .select()
      .from(ingestionRuns)
      .where(eq(ingestionRuns.id, outcome.runId));
    expect(run).toMatchObject({
      status: 'succeeded',
      unitCount: 3,
      embeddingModel: embedder.model,
    });
    for (const field of ['parseMs', 'chunkMs', 'embedMs', 'totalMs', 'embeddingTokens'] as const) {
      expect(run?.[field]).toBeTypeOf('number');
    }
    expect(run?.finishedAt).toBeInstanceOf(Date);
  });

  it('is idempotent: re-ingesting replaces units, chunks and embeddings', async () => {
    const id = await createDocument(FIXTURES.techSpecEnDocx);
    const first = await ingestDocument(deps(), id, options);
    const second = await ingestDocument(deps(), id, options);
    expect(second).toMatchObject({ status: 'succeeded' });
    if (first.status !== 'succeeded') throw new Error('first run failed');

    const chunkRows = await tdb.db.select().from(chunks).where(eq(chunks.documentId, id));
    expect(chunkRows).toHaveLength(first.chunkCount);
    expect(await tdb.db.select().from(chunkEmbeddings)).toHaveLength(first.chunkCount);
    expect(await tdb.db.select().from(ingestionRuns)).toHaveLength(2);
  });

  it('marks unparseable files as failed without throwing (no retry)', async () => {
    const id = await createDocument(FIXTURES.laskuFiPdf, new TextEncoder().encode('not a pdf'));
    const outcome = await ingestDocument(deps(), id, options);
    expect(outcome).toMatchObject({ status: 'failed', error: 'Could not open PDF' });
    const [doc] = await tdb.db.select().from(documents).where(eq(documents.id, id));
    expect(doc).toMatchObject({ status: 'failed', error: 'Could not open PDF' });
  });

  it('re-throws retryable errors after marking the document failed', async () => {
    const id = await createDocument(FIXTURES.laskuFiPdf);
    const flaky: EmbeddingProvider = {
      model: 'flaky',
      dimensions: EMBEDDING_DIMENSIONS,
      embedDocuments: () => Promise.reject(new EmbeddingError('rate limited', true)),
      embedQuery: () => Promise.reject(new Error('unused')),
    };
    await expect(ingestDocument({ ...deps(), embedder: flaky }, id, options)).rejects.toThrow(
      'rate limited',
    );
    const [doc] = await tdb.db.select().from(documents).where(eq(documents.id, id));
    expect(doc).toMatchObject({ status: 'failed', error: 'rate limited' });
    const [run] = await tdb.db.select().from(ingestionRuns);
    expect(run).toMatchObject({ status: 'failed', parseMs: expect.any(Number) as number });
  });
});
