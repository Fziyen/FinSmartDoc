import { DEFAULT_CHUNKING_OPTIONS, FakeEmbeddingProvider, ingestDocument } from '@finsmartdoc/core';
import { EMBEDDING_DIMENSIONS, chunks, documents, eq } from '@finsmartdoc/db';
import { startTestDatabase, type TestDatabase } from '@finsmartdoc/db/testing';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildServer } from '../src/server.js';
import {
  MemoryQueue,
  MemoryStorage,
  coreFixture,
  multipartFile,
  createTestUser,
  testAuthConfig,
  testDemoLimits,
  testRateLimits,
  type TestUser,
} from './helpers.js';

let tdb: TestDatabase;
let app: FastifyInstance;
let alice: TestUser;
let bob: TestUser;
let mallory: TestUser;
let storage: MemoryStorage;
const embedder = new FakeEmbeddingProvider({ dimensions: EMBEDDING_DIMENSIONS });

beforeAll(async () => {
  tdb = await startTestDatabase();
});
afterAll(async () => {
  await tdb.stop();
});
beforeEach(async () => {
  await tdb.truncate();
  storage = new MemoryStorage();
  app = await buildServer({
    db: tdb.db,
    storage,
    queue: new MemoryQueue(),
    embedder,
    now: () => new Date(),
    cloudLlm: null,
    config: {
      maxUploadBytes: 10 * 1024 * 1024,
      auth: testAuthConfig,
      rateLimits: testRateLimits,
      demo: testDemoLimits,
      retrieval: { topK: 8, candidates: 40, rrfK: 60 },
    },
  });
  alice = await createTestUser(app, tdb.db, 'alice');
  bob = await createTestUser(app, tdb.db, 'bob');
  mallory = await createTestUser(app, tdb.db, 'mallory');
});

async function uploadAndIngest(name: string, mime: string): Promise<{ id: string; bytes: Buffer }> {
  const bytes = await coreFixture(name);
  const { payload, headers } = multipartFile(name, mime, bytes);
  const res = await alice.inject({ method: 'POST', url: '/documents', payload, headers });
  const { id } = res.json<{ id: string }>();
  await ingestDocument({ db: tdb.db, storage, embedder }, id, {
    chunking: DEFAULT_CHUNKING_OPTIONS,
    contextHeader: true,
  });
  return { id, bytes };
}

describe('GET /documents list fields', () => {
  it('includes the chunk count and whether the user owns the document', async () => {
    const { id } = await uploadAndIngest('lasku_fi.pdf', 'application/pdf');
    await tdb.db
      .update(documents)
      .set({ aclPrincipals: [bob.id] })
      .where(eq(documents.id, id));

    const mine = await alice.inject({ method: 'GET', url: '/documents' });
    expect(mine.json()).toMatchObject({ documents: [{ id, chunkCount: 2, isOwner: true }] });

    const shared = await bob.inject({
      method: 'GET',
      url: '/documents',
    });
    expect(shared.json()).toMatchObject({ documents: [{ id, isOwner: false }] });
  });
});

describe('DELETE /documents/:id', () => {
  it('deletes the document, its chunks and its stored file', async () => {
    const { id } = await uploadAndIngest('lasku_fi.pdf', 'application/pdf');
    const [doc] = await tdb.db.select().from(documents).where(eq(documents.id, id));
    expect(storage.objects.has(doc?.storageKey ?? '')).toBe(true);

    const res = await alice.inject({ method: 'DELETE', url: `/documents/${id}` });
    expect(res.statusCode).toBe(204);
    expect(await tdb.db.select().from(documents)).toEqual([]);
    expect(await tdb.db.select().from(chunks)).toEqual([]);
    expect(storage.objects.size).toBe(0);

    const again = await alice.inject({ method: 'GET', url: `/documents/${id}` });
    expect(again.statusCode).toBe(404);
  });

  it('forbids deletion by someone the document is only shared with', async () => {
    const { id } = await uploadAndIngest('lasku_fi.pdf', 'application/pdf');
    await tdb.db
      .update(documents)
      .set({ aclPrincipals: [bob.id] })
      .where(eq(documents.id, id));
    const res = await bob.inject({
      method: 'DELETE',
      url: `/documents/${id}`,
    });
    expect(res.statusCode).toBe(403);
    expect(await tdb.db.select().from(documents)).toHaveLength(1);
  });

  it('returns 404 for documents the user cannot see', async () => {
    const { id } = await uploadAndIngest('lasku_fi.pdf', 'application/pdf');
    const res = await mallory.inject({
      method: 'DELETE',
      url: `/documents/${id}`,
    });
    expect(res.statusCode).toBe(404);
  });

  it('still deletes the document when the stored file cannot be removed', async () => {
    const { id } = await uploadAndIngest('lasku_fi.pdf', 'application/pdf');
    storage.delete = () => Promise.reject(new Error('s3 down'));
    const res = await alice.inject({ method: 'DELETE', url: `/documents/${id}` });
    expect(res.statusCode).toBe(204);
    expect(await tdb.db.select().from(documents)).toEqual([]);
  });
});

describe('GET /documents/:id/file and /units', () => {
  it('serves the original file inline with its content type', async () => {
    const { id, bytes } = await uploadAndIngest('lasku_fi.pdf', 'application/pdf');
    const res = await alice.inject({ method: 'GET', url: `/documents/${id}/file` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe("inline; filename*=UTF-8''lasku_fi.pdf");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(res.rawPayload, bytes)).toBe(0);
  });

  it('lists the extracted pages or sections in order', async () => {
    const { id } = await uploadAndIngest(
      'sopimus_fi.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    const res = await alice.inject({ method: 'GET', url: `/documents/${id}/units` });
    const { units } = res.json<{
      units: { ordinal: number; kind: string; headingPath: string[] | null }[];
    }>();
    expect(units.map((u) => u.ordinal)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(units.at(-1)).toMatchObject({
      kind: 'section',
      headingPath: ['3 Maksuehdot', '3.2 Viivästyskorko'],
    });
  });

  it('returns sheet units with their table', async () => {
    const { id } = await uploadAndIngest('budget_en.csv', 'text/csv');
    const res = await alice.inject({ method: 'GET', url: `/documents/${id}/units` });
    const { units } = res.json<{
      units: { kind: string; text: string; sheet: unknown; headingPath: unknown }[];
    }>();
    expect(units).toHaveLength(1);
    expect(units[0]).toMatchObject({
      kind: 'sheet',
      headingPath: null,
      sheet: {
        name: null,
        columns: ['Department', 'Cost centre', 'Budget 2026 (EUR)', 'Notes'],
        rowNumbers: [2, 3, 4, 5, 6],
        rows: expect.arrayContaining([['Finance', 'CC-100', '143000', '']]) as unknown,
      },
    });
  });

  it('returns no sheet for pages', async () => {
    const { id } = await uploadAndIngest('lasku_fi.pdf', 'application/pdf');
    const res = await alice.inject({ method: 'GET', url: `/documents/${id}/units` });
    const { units } = res.json<{ units: { sheet: unknown }[] }>();
    expect(units.every((u) => u.sheet === null)).toBe(true);
  });

  it('hides files and units from users who cannot read the document', async () => {
    const { id } = await uploadAndIngest('lasku_fi.pdf', 'application/pdf');
    for (const url of [`/documents/${id}/file`, `/documents/${id}/units`]) {
      const res = await mallory.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(404);
    }
  });
});
