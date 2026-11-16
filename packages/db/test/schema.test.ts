import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  EMBEDDING_DIMENSIONS,
  chunkEmbeddings,
  chunks,
  documentUnits,
  documents,
  runMigrations,
} from '../src/index.js';
import { startTestDatabase, type TestDatabase } from '../src/testing.js';

let tdb: TestDatabase;

beforeAll(async () => {
  tdb = await startTestDatabase();
});
afterAll(async () => {
  await tdb.stop();
});
beforeEach(async () => {
  await tdb.truncate();
});

async function insertDocumentWithPage(text: string, tsConfig: 'finnish' | 'english' = 'finnish') {
  const [doc] = await tdb.db
    .insert(documents)
    .values({
      ownerId: 'alice',
      title: 'Lasku 2026-001',
      filename: 'lasku.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 1234,
      sha256: `sha-${Math.random()}`,
      storageKey: 'documents/alice/x/lasku.pdf',
    })
    .returning();
  if (!doc) throw new Error('insert failed');
  const [unit] = await tdb.db
    .insert(documentUnits)
    .values({ documentId: doc.id, kind: 'page', ordinal: 0, pageNumber: 1, text })
    .returning();
  if (!unit) throw new Error('insert failed');
  const [chunk] = await tdb.db
    .insert(chunks)
    .values({
      documentId: doc.id,
      unitId: unit.id,
      chunkIndex: 0,
      pageNumber: 1,
      charStart: 0,
      charEnd: text.length,
      language: tsConfig === 'finnish' ? 'fi' : 'en',
      tsConfig,
      content: text,
      tokenEstimate: Math.ceil(text.length / 4),
    })
    .returning();
  if (!chunk) throw new Error('insert failed');
  return { doc, unit, chunk };
}

describe('migrations', () => {
  it('can be re-run without changes', async () => {
    await expect(runMigrations(tdb.db)).resolves.toBeUndefined();
  });

  it('installs pgvector', async () => {
    const res = await tdb.pool.query<{ extversion: string }>(
      "SELECT extversion FROM pg_extension WHERE extname = 'vector'",
    );
    expect(res.rows[0]?.extversion).toBe('0.8.7');
  });
});

describe('chunks.content_tsv (generated column)', () => {
  it('stems Finnish text with the finnish config', async () => {
    const { chunk } = await insertDocumentWithPage(
      'Laskun eräpäivä on 30 päivää laskun päiväyksestä.',
    );

    // "lasku" (nominative) must match "laskun" (genitive) after Finnish stemming.
    const rows = await tdb.db
      .select({ id: chunks.id })
      .from(chunks)
      .where(sql`${chunks.contentTsv} @@ websearch_to_tsquery('finnish', 'lasku')`);
    expect(rows.map((r) => r.id)).toEqual([chunk.id]);
  });

  it('uses the row config, so English text is stemmed as English', async () => {
    const { chunk } = await insertDocumentWithPage('The payment terms are net 30 days.', 'english');
    const rows = await tdb.db
      .select({ id: chunks.id })
      .from(chunks)
      .where(sql`${chunks.contentTsv} @@ websearch_to_tsquery('english', 'payment term')`);
    expect(rows.map((r) => r.id)).toEqual([chunk.id]);
  });
});

describe('constraints', () => {
  it('rejects empty or negative offset ranges', async () => {
    const { doc, unit } = await insertDocumentWithPage('abc');
    await expect(
      tdb.db.insert(chunks).values({
        documentId: doc.id,
        unitId: unit.id,
        chunkIndex: 1,
        charStart: 5,
        charEnd: 5,
        language: 'fi',
        tsConfig: 'finnish',
        content: '',
        tokenEstimate: 0,
      }),
    ).rejects.toThrow();
  });

  it('requires page units to have a page number', async () => {
    const { doc } = await insertDocumentWithPage('abc');
    await expect(
      tdb.db
        .insert(documentUnits)
        .values({ documentId: doc.id, kind: 'page', ordinal: 1, text: 'x' }),
    ).rejects.toThrow();
  });

  it('cascades document deletes to units, chunks and embeddings', async () => {
    const { doc, chunk } = await insertDocumentWithPage('Sopimus on voimassa toistaiseksi.');
    await tdb.db.insert(chunkEmbeddings).values({
      chunkId: chunk.id,
      model: 'test',
      embedding: unitVector(0),
    });

    await tdb.db.delete(documents).where(eq(documents.id, doc.id));

    const counts = await tdb.pool.query<{ units: string; chunks: string; embeddings: string }>(
      `SELECT (SELECT count(*) FROM document_units) AS units,
              (SELECT count(*) FROM chunks) AS chunks,
              (SELECT count(*) FROM chunk_embeddings) AS embeddings`,
    );
    expect(counts.rows[0]).toEqual({ units: '0', chunks: '0', embeddings: '0' });
  });
});

describe('chunk_embeddings', () => {
  it('stores 1024-d vectors and orders by cosine distance', async () => {
    const a = await insertDocumentWithPage('Ensimmäinen');
    const b = await insertDocumentWithPage('Toinen');
    await tdb.db.insert(chunkEmbeddings).values([
      { chunkId: a.chunk.id, model: 'test', embedding: unitVector(0) },
      { chunkId: b.chunk.id, model: 'test', embedding: unitVector(1) },
    ]);

    const query = JSON.stringify(unitVector(1));
    const rows = await tdb.db
      .select({ chunkId: chunkEmbeddings.chunkId })
      .from(chunkEmbeddings)
      .orderBy(sql`${chunkEmbeddings.embedding} <=> ${query}::vector`);
    expect(rows.map((r) => r.chunkId)).toEqual([b.chunk.id, a.chunk.id]);
  });

  it('rejects vectors with the wrong dimension', async () => {
    const { chunk } = await insertDocumentWithPage('x');
    await expect(
      tdb.db
        .insert(chunkEmbeddings)
        .values({ chunkId: chunk.id, model: 'test', embedding: [1, 0, 0] }),
    ).rejects.toThrow();
  });
});

function unitVector(hot: number): number[] {
  const v = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  v[hot] = 1;
  return v;
}
