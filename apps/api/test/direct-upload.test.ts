import { EMBEDDING_DIMENSIONS, documents, eq } from '@finsmartdoc/db';
import { FakeEmbeddingProvider, PDF_MIME, XLSX_MIME } from '@finsmartdoc/core';
import { startTestDatabase, type TestDatabase } from '@finsmartdoc/db/testing';
import type { UploadTokenOptions } from '@finsmartdoc/storage';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildServer } from '../src/server.js';
import {
  MemoryQueue,
  MemoryStorage,
  coreFixture,
  createTestUser,
  testAuthConfig,
  testDemoLimits,
  testRateLimits,
  type TestUser,
} from './helpers.js';

/** A store the browser could upload to: records the tokens it issues. */
class DirectStorage extends MemoryStorage {
  readonly tokens: { key: string; options: UploadTokenOptions }[] = [];
  createUploadToken(key: string, options: UploadTokenOptions) {
    this.tokens.push({ key, options });
    return Promise.resolve(`token-for-${key}`);
  }
}

const NOW = new Date('2026-11-25T12:00:00Z');
const MAX_UPLOAD = 2 * 1024 * 1024;

let tdb: TestDatabase;
let app: FastifyInstance;
let storage: DirectStorage;
let queue: MemoryQueue;
let alice: TestUser;
let bob: TestUser;

beforeAll(async () => {
  tdb = await startTestDatabase();
});
afterAll(async () => {
  await tdb.stop();
});

async function build(store: MemoryStorage) {
  return buildServer({
    db: tdb.db,
    storage: store,
    queue,
    embedder: new FakeEmbeddingProvider({ dimensions: EMBEDDING_DIMENSIONS }),
    now: () => NOW,
    cloudLlm: null,
    config: {
      maxUploadBytes: MAX_UPLOAD,
      auth: testAuthConfig,
      rateLimits: testRateLimits,
      demo: testDemoLimits,
      retrieval: { topK: 8, candidates: 40, rrfK: 60 },
    },
  });
}

beforeEach(async () => {
  await tdb.truncate();
  storage = new DirectStorage();
  queue = new MemoryQueue();
  app = await build(storage);
  alice = await createTestUser(app, tdb.db, 'alice');
  bob = await createTestUser(app, tdb.db, 'bob');
});
afterEach(async () => {
  await app.close();
});

interface Ticket {
  documentId: string;
  pathname: string;
  contentType: string;
  token: string;
}

async function ticket(filename: string, sizeBytes: number, user = alice) {
  return user.inject({
    method: 'POST',
    url: '/documents/uploads',
    payload: { filename, sizeBytes },
  });
}

async function complete(id: string, filename: string, user = alice) {
  return user.inject({
    method: 'POST',
    url: `/documents/uploads/${id}/complete`,
    payload: { filename },
  });
}

/** What the browser does between the two calls: put the bytes at the pathname. */
async function browserPut(t: Ticket, body: Uint8Array) {
  await storage.put(t.pathname, body, t.contentType);
}

describe('direct uploads', () => {
  it('only exist when the store can issue upload tokens', async () => {
    const plain = await build(new MemoryStorage());
    expect(plain.hasRoute({ method: 'POST', url: '/documents/uploads' })).toBe(false);
    await plain.close();
    expect(app.hasRoute({ method: 'POST', url: '/documents/uploads' })).toBe(true);
  });

  it('issues a token bound to a key under the user, the type from the name, and the size', async () => {
    const res = await ticket('Lasku 2026.pdf', 1234);
    expect(res.statusCode).toBe(201);
    const t = res.json<Ticket>();
    expect(t.contentType).toBe(PDF_MIME);
    expect(t.pathname).toBe(
      `documents/${encodeURIComponent(alice.id)}/${t.documentId}/Lasku_2026.pdf`,
    );
    expect(storage.tokens).toEqual([
      {
        key: t.pathname,
        options: {
          contentType: PDF_MIME,
          maxBytes: 1234,
          validUntil: new Date(NOW.getTime() + 15 * 60_000),
        },
      },
    ]);
    expect((await ticket('Budjetti.XLSX', 10)).json<Ticket>().contentType).toBe(XLSX_MIME);
  });

  it('refuses unsupported names and sizes over the limit before issuing a token', async () => {
    expect((await ticket('notes.txt', 10)).statusCode).toBe(415);
    expect((await ticket('big.pdf', MAX_UPLOAD + 1)).statusCode).toBe(413);
    expect(storage.tokens).toHaveLength(0);
  });

  it('registers an uploaded file and queues it', async () => {
    const pdf = await coreFixture('lasku_fi.pdf');
    const t = (await ticket('lasku.pdf', pdf.byteLength)).json<Ticket>();
    await browserPut(t, pdf);

    const res = await complete(t.documentId, 'lasku.pdf');
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({ id: t.documentId, status: 'queued' });
    const [row] = await tdb.db.select().from(documents).where(eq(documents.id, t.documentId));
    expect(row).toMatchObject({
      ownerId: alice.id,
      mimeType: PDF_MIME,
      sizeBytes: pdf.byteLength,
      storageKey: t.pathname,
    });
    expect(queue.jobs).toEqual([{ documentId: t.documentId }]);

    // Registering twice is refused.
    expect((await complete(t.documentId, 'lasku.pdf')).statusCode).toBe(409);
  });

  it('answers 400 when nothing was uploaded', async () => {
    const t = (await ticket('lasku.pdf', 10)).json<Ticket>();
    expect((await complete(t.documentId, 'lasku.pdf')).statusCode).toBe(400);
  });

  it("cannot register another user's upload", async () => {
    const pdf = await coreFixture('lasku_fi.pdf');
    const t = (await ticket('lasku.pdf', pdf.byteLength)).json<Ticket>();
    await browserPut(t, pdf);
    // Bob's key would be under his own prefix, where nothing exists.
    expect((await complete(t.documentId, 'lasku.pdf', bob)).statusCode).toBe(400);
    expect(storage.objects.has(t.pathname)).toBe(true);
  });

  it('deletes the blob when the bytes are not what the name claims', async () => {
    const t = (await ticket('fake.pdf', 20)).json<Ticket>();
    await browserPut(t, new TextEncoder().encode('just some plain text'));
    expect((await complete(t.documentId, 'fake.pdf')).statusCode).toBe(415);
    expect(storage.objects.has(t.pathname)).toBe(false);
    expect(await tdb.db.select().from(documents)).toHaveLength(0);
  });

  it('deletes the blob of a duplicate and points at the existing document', async () => {
    const pdf = await coreFixture('lasku_fi.pdf');
    const first = (await ticket('a.pdf', pdf.byteLength)).json<Ticket>();
    await browserPut(first, pdf);
    await complete(first.documentId, 'a.pdf');

    const second = (await ticket('b.pdf', pdf.byteLength)).json<Ticket>();
    await browserPut(second, pdf);
    const res = await complete(second.documentId, 'b.pdf');
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: { documentId: first.documentId } });
    expect(storage.objects.has(second.pathname)).toBe(false);
  });

  it('streams the original file when the store supports it', async () => {
    const pdf = await coreFixture('lasku_fi.pdf');
    const t = (await ticket('lasku.pdf', pdf.byteLength)).json<Ticket>();
    await browserPut(t, pdf);
    await complete(t.documentId, 'lasku.pdf');
    const streaming = Object.assign(storage, {
      openStream: (key: string) =>
        storage.get(key).then((b) => new Response(b).body as ReadableStream<Uint8Array>),
    });
    expect(streaming.openStream).toBeDefined();
    const res = await alice.inject({ method: 'GET', url: `/documents/${t.documentId}/file` });
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.equals(pdf)).toBe(true);
  });
});
