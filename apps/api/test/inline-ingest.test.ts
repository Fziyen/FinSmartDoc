import { DEFAULT_CHUNKING_OPTIONS, FakeEmbeddingProvider, type JobLogger } from '@finsmartdoc/core';
import { EMBEDDING_DIMENSIONS, documents, eq } from '@finsmartdoc/db';
import { startTestDatabase, type TestDatabase } from '@finsmartdoc/db/testing';
import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createInlineIngestQueue,
  createPgBossIngestQueue,
  type InlineIngestQueue,
} from '../src/queue.js';
import { buildServer } from '../src/server.js';
import {
  MemoryQueue,
  MemoryStorage,
  coreFixture,
  createTestUser,
  multipartFile,
  testAuthConfig,
  testDemoLimits,
  testRateLimits,
  type TestUser,
} from './helpers.js';

const silent: JobLogger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => silent,
};

let tdb: TestDatabase;
beforeAll(async () => {
  tdb = await startTestDatabase();
});
afterAll(async () => {
  await tdb.stop();
});

function serverDeps(storage: MemoryStorage, queue: MemoryQueue | InlineIngestQueue) {
  return {
    db: tdb.db,
    storage,
    queue,
    embedder: new FakeEmbeddingProvider({ dimensions: EMBEDDING_DIMENSIONS }),
    now: () => new Date(),
    cloudLlm: null,
    config: {
      maxUploadBytes: 2 * 1024 * 1024,
      auth: testAuthConfig,
      rateLimits: testRateLimits,
      demo: testDemoLimits,
      retrieval: { topK: 8, candidates: 40, rrfK: 60 },
    },
  };
}

describe('inline ingestion (no worker)', () => {
  let storage: MemoryStorage;
  let queue: InlineIngestQueue;
  let app: FastifyInstance;
  let alice: TestUser;
  let background: Promise<unknown>[];
  let clock: number;

  beforeEach(async () => {
    await tdb.truncate();
    storage = new MemoryStorage();
    background = [];
    clock = 1_000_000;
    queue = await createInlineIngestQueue({
      connectionString: tdb.connectionString,
      onError: (err) => {
        throw err;
      },
      deps: {
        db: tdb.db,
        storage,
        embedder: new FakeEmbeddingProvider({ dimensions: EMBEDDING_DIMENSIONS }),
      },
      options: { chunking: DEFAULT_CHUNKING_OPTIONS, contextHeader: true },
      log: silent,
      runInBackground: (work) => background.push(work),
      now: () => clock,
    });
    app = await buildServer(serverDeps(storage, queue));
    alice = await createTestUser(app, tdb.db, 'alice');
  });
  afterEach(async () => {
    await Promise.all(background);
    await app.close();
    await queue.stop();
  });

  async function upload(name: string, fixture = 'lasku_fi.pdf') {
    const pdf = await coreFixture(fixture);
    const { payload, headers } = multipartFile(name, 'application/pdf', pdf);
    const res = await alice.inject({ method: 'POST', url: '/documents', payload, headers });
    expect(res.statusCode).toBe(201);
    return res.json<{ id: string }>().id;
  }

  async function statusOf(id: string) {
    const [row] = await tdb.db
      .select({ status: documents.status })
      .from(documents)
      .where(eq(documents.id, id));
    return row?.status;
  }

  it('processes an upload in the background after responding', async () => {
    const id = await upload('lasku.pdf');
    expect(background).toHaveLength(1);
    await Promise.all(background);
    expect(await statusOf(id)).toBe('ready');
    // Nothing is left for a later drain.
    expect(await queue.drain(5)).toBe(0);
  });

  it('a document list with waiting documents kicks the queue, at most every 15 s', async () => {
    // A job queued with no inline run behind it, as if the upload's function had ended
    // first: upload through a server with a plain producer, not the inline queue.
    const producer = await createPgBossIngestQueue(tdb.connectionString, (err) => {
      throw err;
    });
    const plain = await buildServer({
      ...serverDeps(storage, new MemoryQueue()),
      queue: producer,
    });
    const pdf = await coreFixture('lasku_fi.pdf');
    const { payload, headers } = multipartFile('lasku.pdf', 'application/pdf', pdf);
    const res = await plain.inject({
      method: 'POST',
      url: '/documents',
      payload,
      headers: { ...alice.headers, ...headers },
    });
    await plain.close();
    await producer.stop();
    expect(res.statusCode).toBe(201);
    const id = res.json<{ id: string }>().id;
    expect(background).toHaveLength(0);

    await alice.inject({ method: 'GET', url: '/documents' });
    expect(background).toHaveLength(1);
    await Promise.all(background);
    expect(await statusOf(id)).toBe('ready');

    // Ready now, so the list no longer kicks; and a waiting list within 15 s would not.
    clock += 1_000;
    await alice.inject({ method: 'GET', url: '/documents' });
    expect(background).toHaveLength(1);
  });

  it('kicks closer together than 15 s are ignored', () => {
    queue.kick();
    queue.kick();
    clock += 14_999;
    queue.kick();
    expect(background).toHaveLength(1);
    clock += 1;
    queue.kick();
    expect(background).toHaveLength(2);
  });

  it('maintain() supervises and drains what is waiting', async () => {
    const id = await upload('lasku.pdf');
    // Drop the upload's own background run on the floor: maintain() must pick the job up.
    background.length = 0;
    const ran = await queue.maintain(5);
    expect(ran).toBeLessThanOrEqual(1);
    await expect.poll(() => statusOf(id), { timeout: 10_000 }).toBe('ready');
  });

  it('a failing job is failed in pg-boss and does not block the next one', async () => {
    const first = await upload('a.pdf');
    await Promise.all(background);
    background.length = 0;
    // The next job's file is gone from storage: ingestion throws, the job is failed.
    const second = await upload('b.pdf', 'contract_en.pdf');
    const [row] = await tdb.db
      .select({ key: documents.storageKey })
      .from(documents)
      .where(eq(documents.id, second));
    storage.objects.delete(row?.key ?? '');
    await Promise.all(background);
    expect(await statusOf(first)).toBe('ready');
    expect(await statusOf(second)).not.toBe('ready');
  });
});

describe('GET /internal/cron', () => {
  let app: FastifyInstance;
  const secret = 'a-long-enough-cron-secret';

  afterEach(async () => {
    await app.close();
  });

  it('does not exist without CRON_SECRET', async () => {
    app = await buildServer(serverDeps(new MemoryStorage(), new MemoryQueue()));
    expect(app.hasRoute({ method: 'GET', url: '/internal/cron' })).toBe(false);
  });

  it('rejects a missing or wrong secret and runs maintenance with the right one', async () => {
    const queue = Object.assign(new MemoryQueue(), {
      maintain: (max: number) => Promise.resolve(Math.min(max, 2)),
    });
    const deps = serverDeps(new MemoryStorage(), queue);
    app = await buildServer({ ...deps, config: { ...deps.config, cronSecret: secret } });

    expect((await app.inject({ method: 'GET', url: '/internal/cron' })).statusCode).toBe(401);
    const wrong = await app.inject({
      method: 'GET',
      url: '/internal/cron',
      headers: { authorization: 'Bearer not-the-secret-at-all!!' },
    });
    expect(wrong.statusCode).toBe(401);

    const ok = await app.inject({
      method: 'GET',
      url: '/internal/cron',
      headers: { authorization: `Bearer ${secret}` },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ sessions: 0, guests: 0, processed: 2 });
  });
});
