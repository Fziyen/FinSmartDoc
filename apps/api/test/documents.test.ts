import {
  DEFAULT_CHUNKING_OPTIONS,
  CSV_MIME,
  DOCX_MIME,
  FakeEmbeddingProvider,
  PDF_MIME,
  XLSX_MIME,
  ingestDocument,
} from '@finsmartdoc/core';
import { EMBEDDING_DIMENSIONS, documents, eq } from '@finsmartdoc/db';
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
let queue: MemoryQueue;

const MAX_UPLOAD = 2 * 1024 * 1024;

beforeAll(async () => {
  tdb = await startTestDatabase();
});
afterAll(async () => {
  await tdb.stop();
});
beforeEach(async () => {
  await tdb.truncate();
  storage = new MemoryStorage();
  queue = new MemoryQueue();
  app = await buildServer({
    db: tdb.db,
    storage,
    queue,
    embedder: new FakeEmbeddingProvider({ dimensions: EMBEDDING_DIMENSIONS }),
    now: () => new Date(),
    cloudLlm: null,
    config: {
      maxUploadBytes: MAX_UPLOAD,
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

async function upload(filename: string, contentType: string, body: Uint8Array, user?: TestUser) {
  const { payload, headers } = multipartFile(filename, contentType, body);
  return (user ?? alice).inject({ method: 'POST', url: '/documents', payload, headers });
}

describe('GET /health', () => {
  it('reports ok when database and storage respond', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', checks: { database: true, storage: true } });
  });

  it('returns 503 when storage is unreachable', async () => {
    storage.healthy = false;
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ status: 'degraded', checks: { storage: false } });
  });
});

describe('POST /documents', () => {
  it('stores a PDF, creates a queued document and enqueues ingestion', async () => {
    const pdf = await coreFixture('lasku_fi.pdf');
    const res = await upload('Lasku 2026-0142.pdf', 'application/pdf', pdf);

    expect(res.statusCode).toBe(201);
    const { id, status } = res.json<{ id: string; status: string }>();
    expect(status).toBe('queued');

    const [row] = await tdb.db.select().from(documents).where(eq(documents.id, id));
    expect(row).toMatchObject({
      ownerId: alice.id,
      title: 'Lasku 2026-0142',
      filename: 'Lasku 2026-0142.pdf',
      mimeType: PDF_MIME,
      sizeBytes: pdf.byteLength,
      status: 'queued',
    });
    expect(storage.objects.get(row?.storageKey ?? '')?.body.byteLength).toBe(pdf.byteLength);
    expect(queue.jobs).toEqual([{ documentId: id }]);
  });

  it('detects DOCX from its bytes and name, not the declared content type', async () => {
    const docx = await coreFixture('sopimus_fi.docx');
    const res = await upload('sopimus.docx', 'application/octet-stream', docx);
    expect(res.statusCode).toBe(201);
    const [row] = await tdb.db.select().from(documents);
    expect(row?.mimeType).toBe(DOCX_MIME);
  });

  it('detects XLSX from the workbook inside the ZIP, even with a misleading name', async () => {
    const xlsx = await coreFixture('laskut_fi.xlsx');
    const res = await upload('laskut.docx', 'application/octet-stream', xlsx);
    expect(res.statusCode).toBe(201);
    const [row] = await tdb.db.select().from(documents);
    expect(row?.mimeType).toBe(XLSX_MIME);
  });

  it('accepts CSV by name or by the content type browsers send for it', async () => {
    const csv = await coreFixture('budget_en.csv');
    // Windows browsers send Excel's legacy type for .csv files.
    expect((await upload('budget.csv', 'application/vnd.ms-excel', csv)).statusCode).toBe(201);
    const semicolons = await coreFixture('kostnader_sv.csv');
    expect((await upload('kostnader', 'text/csv', semicolons)).statusCode).toBe(201);
    const rows = await tdb.db.select().from(documents);
    expect(rows.map((r) => r.mimeType)).toEqual([CSV_MIME, CSV_MIME]);
  });

  it('rejects a binary file named .csv', async () => {
    const res = await upload('data.csv', 'text/csv', Uint8Array.from([0x41, 0x00, 0x42, 0x2c]));
    expect(res.statusCode).toBe(415);
  });

  it('rejects unsupported files with 415', async () => {
    const res = await upload('notes.txt', 'application/pdf', new TextEncoder().encode('hello'));
    expect(res.statusCode).toBe(415);
    expect(res.json()).toMatchObject({ error: { code: 'unsupported_media_type' } });
    expect(queue.jobs).toEqual([]);
  });

  it('rejects empty files with 400', async () => {
    const res = await upload('empty.pdf', 'application/pdf', new Uint8Array());
    expect(res.statusCode).toBe(400);
  });

  it('rejects files over the upload limit with 413', async () => {
    const big = new Uint8Array(MAX_UPLOAD + 1);
    big.set(new TextEncoder().encode('%PDF-1.7'));
    const res = await upload('big.pdf', 'application/pdf', big);
    expect(res.statusCode).toBe(413);
    expect(storage.objects.size).toBe(0);
  });

  it('returns 409 with the existing id when the same user uploads the same file again', async () => {
    const pdf = await coreFixture('contract_en.pdf');
    const first = await upload('contract.pdf', 'application/pdf', pdf);
    const second = await upload('contract-copy.pdf', 'application/pdf', pdf);
    expect(second.statusCode).toBe(409);
    expect(second.json()).toMatchObject({
      error: { code: 'conflict', documentId: first.json<{ id: string }>().id },
    });
  });

  it('allows a different user to upload the same file', async () => {
    const pdf = await coreFixture('contract_en.pdf');
    await upload('contract.pdf', 'application/pdf', pdf, alice);
    const res = await upload('contract.pdf', 'application/pdf', pdf, bob);
    expect(res.statusCode).toBe(201);
  });

  it('marks the document failed when the job cannot be queued', async () => {
    queue.failNext = true;
    const res = await upload('lasku.pdf', 'application/pdf', await coreFixture('lasku_fi.pdf'));
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({
      error: { code: 'internal_error', message: 'Internal server error' },
    });
    const [row] = await tdb.db.select().from(documents);
    expect(row).toMatchObject({ status: 'failed' });
  });
});

describe('GET /documents and /documents/:id', () => {
  it('lists only documents the user can read', async () => {
    await upload('a.pdf', 'application/pdf', await coreFixture('lasku_fi.pdf'), alice);
    await upload('b.pdf', 'application/pdf', await coreFixture('contract_en.pdf'), bob);

    const res = await bob.inject({
      method: 'GET',
      url: '/documents',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ documents: { filename: string }[] }>();
    expect(body.documents.map((d) => d.filename)).toEqual(['b.pdf']);
  });

  it('shows status and counts once the worker has ingested the document', async () => {
    const created = await upload('sopimus.docx', DOCX_MIME, await coreFixture('sopimus_fi.docx'));
    const { id } = created.json<{ id: string }>();

    const before = await alice.inject({ method: 'GET', url: `/documents/${id}` });
    expect(before.json()).toMatchObject({ status: 'queued', unitCount: 0, chunkCount: 0 });

    // What the worker does for the queued job.
    await ingestDocument(
      {
        db: tdb.db,
        storage,
        embedder: new FakeEmbeddingProvider({ dimensions: EMBEDDING_DIMENSIONS }),
      },
      id,
      { chunking: DEFAULT_CHUNKING_OPTIONS, contextHeader: true },
    );

    const after = await alice.inject({ method: 'GET', url: `/documents/${id}` });
    expect(after.statusCode).toBe(200);
    expect(after.json()).toMatchObject({
      id,
      status: 'ready',
      language: 'fi',
      unitCount: 7,
      chunkCount: 7,
      error: null,
      latestRun: {
        status: 'succeeded',
        parseMs: expect.any(Number) as number,
        embedMs: expect.any(Number) as number,
        embeddingModel: 'fake-hash-v1',
      },
    });
  });

  it("returns 404 for another user's document and 400 for a malformed id", async () => {
    const created = await upload('a.pdf', 'application/pdf', await coreFixture('lasku_fi.pdf'));
    const { id } = created.json<{ id: string }>();

    const other = await mallory.inject({
      method: 'GET',
      url: `/documents/${id}`,
    });
    expect(other.statusCode).toBe(404);

    const malformed = await alice.inject({ method: 'GET', url: '/documents/not-a-uuid' });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json()).toMatchObject({ error: { code: 'validation_error' } });
  });
});
