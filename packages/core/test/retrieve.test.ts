import { EMBEDDING_DIMENSIONS, documents, eq } from '@finsmartdoc/db';
import { startTestDatabase, type TestDatabase } from '@finsmartdoc/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_CHUNKING_OPTIONS } from '../src/chunking/chunker.js';
import { FakeEmbeddingProvider } from '../src/embedding/fake.js';
import { ingestDocument } from '../src/pipeline/ingest.js';
import { retrieve, type RankedChunk } from '../src/retrieval/retrieve.js';
import { userContextFor } from '../src/user-context.js';
import { FIXTURES, loadFixture, mimeFor } from './helpers.js';

/**
 * Seeded through the real ingest path (parse → chunk → fake embeddings):
 *   alice: lasku_fi.pdf, contract_en.pdf, sopimus_fi.docx, and a document still processing
 *   bob:   tech_spec_en.docx
 *   sven:  faktura_sv.pdf, avtal_sv.docx (kept apart so alice's rankings stay fixed)
 *   carla: laskut_fi.xlsx, budget_en.csv, kostnader_sv.csv (spreadsheets)
 */
let tdb: TestDatabase;
const embedder = new FakeEmbeddingProvider({ dimensions: EMBEDDING_DIMENSIONS });
const alice = userContextFor('alice');
const bob = userContextFor('bob');
const sven = userContextFor('sven');
const carla = userContextFor('carla');
const ids: Record<string, string> = {};

async function seed(owner: string, fixture: string, ingest = true): Promise<string> {
  const bytes = await loadFixture(fixture);
  const key = `${owner}/${fixture}`;
  const [row] = await tdb.db
    .insert(documents)
    .values({
      ownerId: owner,
      title: fixture,
      filename: fixture,
      mimeType: mimeFor(fixture),
      sizeBytes: bytes.byteLength,
      sha256: key,
      storageKey: key,
    })
    .returning({ id: documents.id });
  if (!row) throw new Error('insert failed');
  if (ingest) {
    await ingestDocument(
      { db: tdb.db, storage: { get: () => Promise.resolve(bytes) }, embedder },
      row.id,
      { chunking: DEFAULT_CHUNKING_OPTIONS, contextHeader: true },
    );
  }
  return row.id;
}

beforeAll(async () => {
  tdb = await startTestDatabase();
  ids.lasku = await seed('alice', FIXTURES.laskuFiPdf);
  ids.contract = await seed('alice', FIXTURES.contractEnPdf);
  ids.sopimus = await seed('alice', FIXTURES.sopimusFiDocx);
  ids.techSpec = await seed('bob', FIXTURES.techSpecEnDocx);
  ids.faktura = await seed('sven', FIXTURES.fakturaSvPdf);
  ids.avtal = await seed('sven', FIXTURES.avtalSvDocx);
  ids.laskut = await seed('carla', FIXTURES.laskutFiXlsx);
  ids.budget = await seed('carla', FIXTURES.budgetEnCsv);
  ids.kostnader = await seed('carla', FIXTURES.kostnaderSvCsv);
  // Uploaded but not processed yet: must never be retrieved.
  ids.pending = await seed('alice', FIXTURES.mixedPdf, false);
});
afterAll(async () => {
  await tdb.stop();
});

const deps = () => ({ db: tdb.db, embedder });
const docIds = (chunks: RankedChunk[]) => new Set(chunks.map((c) => c.documentId));

describe('retrieve', () => {
  it('finds Finnish content through Finnish stemming ("laskun" ↔ "lasku")', async () => {
    const { chunks, queryLanguage } = await retrieve(deps(), 'Mikä on laskun eräpäivä?', alice);
    expect(queryLanguage).toBe('fi');
    // Full-text ranks the page-1 chunk (which has "Eräpäivä") first. With RRF it ties
    // with page 2 (vector rank 1, text rank 2), so it is in the top two either way.
    const textTop = chunks.find((c) => c.textRank === 1);
    expect(textTop).toMatchObject({ documentId: ids.lasku, pageNumber: 1 });
    expect(textTop?.content).toContain('Eräpäivä: 14.12.2026');
    expect(chunks.slice(0, 2).map((c) => c.chunkId)).toContain(textTop?.chunkId);
  });

  it('breaks RRF ties deterministically (best branch rank, then vector distance)', async () => {
    const runs = await Promise.all(
      [1, 2, 3].map(() => retrieve(deps(), 'Mikä on laskun eräpäivä?', alice)),
    );
    const orders = runs.map((r) => r.chunks.map((c) => c.chunkId).join(','));
    expect(new Set(orders).size).toBe(1);
    const [first, second] = runs[0]?.chunks ?? [];
    if (first && second && first.score === second.score) {
      expect(first.vectorDistance ?? Infinity).toBeLessThanOrEqual(
        second.vectorDistance ?? Infinity,
      );
    }
  });

  it('finds English content with English stemming ("guaranteed" ↔ "guarantees")', async () => {
    const { chunks } = await retrieve(deps(), 'What monthly availability is guaranteed?', alice);
    expect(chunks[0]).toMatchObject({ documentId: ids.contract, pageNumber: 2 });
    expect(chunks[0]?.content).toContain('99.5 percent');
  });

  it('finds Swedish content through Swedish stemming ("uppsägningstid" ↔ "Uppsägningstiden")', async () => {
    // The simple config would not match: it keeps "uppsägningstiden" unstemmed.
    const { chunks, queryLanguage } = await retrieve(
      deps(),
      'Vilken uppsägningstid gäller för avtalet?',
      sven,
    );
    expect(queryLanguage).toBe('sv');
    const textTop = chunks.find((c) => c.textRank === 1);
    expect(textTop).toMatchObject({
      documentId: ids.avtal,
      language: 'sv',
      sectionHeading: '3 Avtalstid och uppsägning',
    });
    expect(textTop?.content).toContain('Uppsägningstiden är tre månader');
  });

  it('matches Swedish inflections in a PDF ("förseningsavgiften" ↔ "förseningsavgift")', async () => {
    const { chunks } = await retrieve(deps(), 'Hur stor är förseningsavgiften?', sven, {
      documentIds: [ids.faktura ?? ''],
    });
    const textTop = chunks.find((c) => c.textRank === 1);
    expect(textTop).toMatchObject({ documentId: ids.faktura, pageNumber: 2, language: 'sv' });
    expect(textTop?.content).toContain('förseningsavgift på 7,00 euro');
  });

  it('returns DOCX citation metadata: heading path, section and paragraph range', async () => {
    const { chunks } = await retrieve(deps(), 'viivästyskorko huomautusmaksu', alice, {
      documentIds: [ids.sopimus ?? ''],
    });
    expect(chunks[0]).toMatchObject({
      documentId: ids.sopimus,
      pageNumber: null,
      headingPath: ['3 Maksuehdot', '3.2 Viivästyskorko'],
      sectionHeading: '3.2 Viivästyskorko',
      paragraphStart: 0,
      paragraphEnd: 1,
    });
  });

  it('returns sheet citation metadata for an XLSX row (sheet name and row range)', async () => {
    const { chunks } = await retrieve(deps(), 'Mikä on laskun 2026-0142 eräpäivä?', carla, {
      documentIds: [ids.laskut ?? ''],
    });
    const hit = chunks.find((c) => c.content.includes('Laskunumero: 2026-0142'));
    expect(hit).toMatchObject({
      documentId: ids.laskut,
      pageNumber: null,
      sectionHeading: null,
      sheetName: 'Laskut',
      rowEnd: 42,
    });
    expect(hit?.content).toContain('Eräpäivä: 2026-12-14');
    expect(hit?.textRank).toBe(1);
  });

  it('finds CSV rows by column label and value, with English stemming', async () => {
    const { chunks } = await retrieve(deps(), 'What budget does Customer Support have?', carla);
    const textTop = chunks.find((c) => c.textRank === 1);
    expect(textTop).toMatchObject({
      documentId: ids.budget,
      sheetName: null,
      rowStart: 2,
      rowEnd: 6,
      language: 'en',
    });
  });

  it('finds Swedish CSV rows ("utbildningen" ↔ "Utbildning")', async () => {
    const { chunks } = await retrieve(deps(), 'Vad kostade utbildningen?', carla, {
      documentIds: [ids.kostnader ?? ''],
    });
    expect(chunks[0]).toMatchObject({ documentId: ids.kostnader, language: 'sv', rowStart: 2 });
    expect(chunks[0]?.content).toContain('Belopp (€): 1 150,00');
  });

  it('keeps spreadsheets private to their owner', async () => {
    const { chunks } = await retrieve(deps(), 'Laskunumero eräpäivä budget', alice);
    expect(docIds(chunks).has(ids.laskut ?? '')).toBe(false);
    expect(docIds(chunks).has(ids.budget ?? '')).toBe(false);
  });

  describe('access filtering (inside SQL)', () => {
    const techQuery = 'correlation identifier health metrics downstream dependency';

    it("never returns another user's documents", async () => {
      const forAlice = await retrieve(deps(), techQuery, alice, { topK: 20 });
      expect(docIds(forAlice.chunks).has(ids.techSpec ?? '')).toBe(false);

      const forBob = await retrieve(deps(), techQuery, bob, { topK: 20 });
      expect(docIds(forBob.chunks)).toEqual(new Set([ids.techSpec]));
    });

    it('includes documents shared through acl_principals', async () => {
      await tdb.db
        .update(documents)
        .set({ aclPrincipals: ['alice'] })
        .where(eq(documents.id, ids.techSpec ?? ''));
      try {
        const { chunks } = await retrieve(deps(), techQuery, alice);
        expect(chunks[0]?.documentId).toBe(ids.techSpec);
      } finally {
        await tdb.db
          .update(documents)
          .set({ aclPrincipals: [] })
          .where(eq(documents.id, ids.techSpec ?? ''));
      }
    });

    it('matches group principals, not only the user id', async () => {
      await tdb.db
        .update(documents)
        .set({ aclPrincipals: ['group:finance'] })
        .where(eq(documents.id, ids.techSpec ?? ''));
      try {
        const carol = userContextFor('carol', ['group:finance']);
        const { chunks } = await retrieve(deps(), techQuery, carol);
        expect(docIds(chunks)).toEqual(new Set([ids.techSpec]));
        const dave = userContextFor('dave', ['group:sales']);
        expect((await retrieve(deps(), techQuery, dave)).chunks).toEqual([]);
      } finally {
        await tdb.db
          .update(documents)
          .set({ aclPrincipals: [] })
          .where(eq(documents.id, ids.techSpec ?? ''));
      }
    });

    it('excludes documents that are not ready', async () => {
      const { chunks } = await retrieve(deps(), 'project status report migration', alice, {
        topK: 50,
      });
      expect(docIds(chunks).has(ids.pending ?? '')).toBe(false);
    });
  });

  it('restricts results to documentIds', async () => {
    const { chunks } = await retrieve(deps(), 'maksuaika 30 päivää', alice, {
      documentIds: [ids.lasku ?? ''],
      topK: 20,
    });
    expect(chunks.length).toBeGreaterThan(0);
    expect(docIds(chunks)).toEqual(new Set([ids.lasku]));
  });

  it('fuses vector and full-text ranks with reciprocal rank fusion', async () => {
    const rrfK = 60;
    const { chunks } = await retrieve(deps(), 'maksuaika 30 päivää netto viivästyskorko', alice, {
      topK: 10,
      rrfK,
    });
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.vectorRank !== null || c.textRank !== null).toBe(true);
      const expected =
        (c.vectorRank ? 1 / (rrfK + c.vectorRank) : 0) + (c.textRank ? 1 / (rrfK + c.textRank) : 0);
      expect(c.score).toBeCloseTo(expected, 10);
    }
    const scores = chunks.map((c) => c.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    // A chunk found by both branches outranks one found by a single branch at the same rank.
    expect(chunks[0]?.vectorRank).not.toBeNull();
    expect(chunks[0]?.textRank).not.toBeNull();
  });

  it('uses only embeddings of the current model; full-text still works', async () => {
    const otherModel = new FakeEmbeddingProvider({
      dimensions: EMBEDDING_DIMENSIONS,
      model: 'not-ingested',
    });
    const { chunks, embeddingModel } = await retrieve(
      { db: tdb.db, embedder: otherModel },
      'laskun eräpäivä',
      alice,
    );
    expect(embeddingModel).toBe('not-ingested');
    expect(chunks.length).toBeGreaterThan(0);
    for (const c of chunks) expect(c.vectorRank).toBeNull();
  });

  it('respects topK and reports timings and token usage', async () => {
    const result = await retrieve(deps(), 'sopimus', alice, { topK: 3 });
    expect(result.chunks.length).toBeLessThanOrEqual(3);
    expect(result.timings.embedMs).toBeGreaterThanOrEqual(0);
    expect(result.timings.searchMs).toBeGreaterThanOrEqual(0);
    expect(result.usage.embeddingTokens).toBe(1);
  });

  it('returns nothing for an empty query without calling the embedder', async () => {
    const before = embedder.calls.length;
    const result = await retrieve(deps(), '   ', alice);
    expect(result.chunks).toEqual([]);
    expect(embedder.calls.length).toBe(before);
  });

  it('handles queries with full-text operators and quotes safely', async () => {
    const { chunks } = await retrieve(
      deps(),
      `"service level" -backup OR 'quoted' & | ! :*`,
      alice,
    );
    expect(Array.isArray(chunks)).toBe(true);
  });

  it('rejects invalid options', async () => {
    await expect(retrieve(deps(), 'x', alice, { topK: 0 })).rejects.toThrow(RangeError);
  });
});
