import { randomUUID } from 'node:crypto';
import {
  DEFAULT_CHUNKING_OPTIONS,
  FakeEmbeddingProvider,
  FakeLlmProvider,
  LlmError,
  ingestDocument,
  type LlmProvider,
} from '@finsmartdoc/core';
import {
  EMBEDDING_DIMENSIONS,
  authEvents,
  documents,
  queryLogs,
  usageEvents,
  users,
} from '@finsmartdoc/db';
import { startTestDatabase, type TestDatabase } from '@finsmartdoc/db/testing';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEMO_OWNER_ID, SAMPLES_PRINCIPAL, type DemoLimits } from '../src/demo/config.js';
import { EVENT_RETENTION_DAYS, pruneExpiredGuests, pruneOldEvents } from '../src/demo/guests.js';
import { buildServer } from '../src/server.js';
import {
  MemoryQueue,
  MemoryStorage,
  TEST_ORIGIN,
  coreFixture,
  createTestUser,
  multipartFile,
  testAuthConfig,
  testDemoLimits,
  testRateLimits,
  type TestUser,
} from './helpers.js';

let tdb: TestDatabase;
let app: FastifyInstance;
let storage: MemoryStorage;
let clock: Date;
let sampleId: string;
const embedder = new FakeEmbeddingProvider({ dimensions: EMBEDDING_DIMENSIONS });
const COOKIE = '__Host-fsd_session';

beforeAll(async () => {
  tdb = await startTestDatabase();
});
afterAll(async () => {
  await tdb.stop();
});

interface Overrides {
  demo?: (d: DemoLimits) => DemoLimits;
  cloudLlm?: LlmProvider | null;
  guestRate?: number;
}

async function makeApp(o: Overrides = {}) {
  return buildServer({
    db: tdb.db,
    storage,
    queue: new MemoryQueue(),
    embedder,
    cloudLlm: o.cloudLlm === undefined ? new FakeLlmProvider() : o.cloudLlm,
    now: () => clock,
    config: {
      maxUploadBytes: 20 * 1024 * 1024,
      retrieval: { topK: 8, candidates: 40, rrfK: 60 },
      auth: testAuthConfig,
      rateLimits: {
        ...testRateLimits,
        ...(o.guestRate ? { guest: { max: o.guestRate, timeWindow: 3_600_000 } } : {}),
      },
      demo: (o.demo ?? ((d) => d))(structuredClone(testDemoLimits)),
    },
  });
}

/** Adds the invoice fixture to the shared sample library and ingests it. */
async function addSample(): Promise<string> {
  const id = randomUUID();
  const bytes = await coreFixture('lasku_fi.pdf');
  await storage.put(`samples/${id}`, bytes, 'application/pdf');
  await tdb.db.insert(documents).values({
    id,
    ownerId: DEMO_OWNER_ID,
    aclPrincipals: [SAMPLES_PRINCIPAL],
    title: 'Sample invoice',
    filename: 'lasku_fi.pdf',
    mimeType: 'application/pdf',
    sizeBytes: bytes.byteLength,
    sha256: 'sample-' + id,
    storageKey: `samples/${id}`,
  });
  await ingestDocument({ db: tdb.db, storage, embedder }, id, {
    chunking: DEFAULT_CHUNKING_OPTIONS,
    contextHeader: true,
  });
  return id;
}

beforeEach(async () => {
  await tdb.truncate();
  storage = new MemoryStorage();
  clock = new Date('2026-11-24T12:00:00Z');
  app = await makeApp();
  sampleId = await addSample();
});

async function guest(): Promise<{ headers: Record<string, string>; res: LightMyRequestResponse }> {
  const res = await app.inject({
    method: 'POST',
    url: '/auth/guest',
    headers: { origin: TEST_ORIGIN },
  });
  expect(res.statusCode).toBe(201);
  const token = res.cookies.find((c) => c.name === COOKIE)?.value ?? '';
  return { res, headers: { cookie: `${COOKIE}=${token}`, origin: TEST_ORIGIN } };
}

function ask(
  headers: Record<string, string>,
  model: 'cloud',
  question = 'Mikä on laskun eräpäivä?',
) {
  return app.inject({ method: 'POST', url: '/query', headers, payload: { question, model } });
}

/** The local tier: prepare on the server, "generate" here, complete on the server. */
async function askLocal(headers: Record<string, string>, question = 'Mikä on laskun eräpäivä?') {
  const prep = await app.inject({
    method: 'POST',
    url: '/query/local/prepare',
    headers,
    payload: { question, provider: 'lmstudio', model: 'qwen3-4b' },
  });
  expect(prep.statusCode).toBe(200);
  const { queryId } = prep.json<{ queryId: string }>();
  const output = JSON.stringify({
    found: true,
    answer: 'Eräpäivä [C1].',
    citations: [{ chunk: 'C1', quote: 'Eräpäivä' }],
  });
  return app.inject({
    method: 'POST',
    url: `/query/local/${queryId}/complete`,
    headers,
    payload: { output, model: 'qwen3-4b', generateMs: 1200 },
  });
}

describe('guest sessions', () => {
  it('starts a guest session that ends when the guest expires', async () => {
    const { res, headers } = await guest();
    expect(res.json()).toMatchObject({ user: { kind: 'guest', displayName: 'Guest' } });
    const cookie = res.cookies.find((c) => c.name === COOKIE);
    expect(cookie?.expires?.getTime()).toBe(clock.getTime() + testDemoLimits.guest.ttlMs);

    const me = await app.inject({ method: 'GET', url: '/auth/me', headers });
    expect(me.json()).toMatchObject({
      user: { kind: 'guest', expiresAt: '2026-11-25T12:00:00.000Z' },
    });

    clock = new Date(clock.getTime() + testDemoLimits.guest.ttlMs + 1000);
    expect((await app.inject({ method: 'GET', url: '/auth/me', headers })).statusCode).toBe(401);
  });

  it('cannot use account settings such as 2FA', async () => {
    const { headers } = await guest();
    const res = await app.inject({ method: 'GET', url: '/auth/2fa', headers });
    expect(res.statusCode).toBe(403);
  });

  it('is capped globally and rate limited per IP', async () => {
    app = await makeApp({ demo: (d) => ({ ...d, guest: { ...d.guest, maxActive: 1 } }) });
    await guest();
    const full = await app.inject({
      method: 'POST',
      url: '/auth/guest',
      headers: { origin: TEST_ORIGIN },
    });
    expect(full.statusCode).toBe(503);

    await tdb.truncate();
    app = await makeApp({ guestRate: 2 });
    await guest();
    await guest();
    const limited = await app.inject({
      method: 'POST',
      url: '/auth/guest',
      headers: { origin: TEST_ORIGIN },
    });
    expect(limited.statusCode).toBe(429);
  });

  it('can be turned off', async () => {
    app = await makeApp({ demo: (d) => ({ ...d, guest: { ...d.guest, enabled: false } }) });
    const res = await app.inject({
      method: 'POST',
      url: '/auth/guest',
      headers: { origin: TEST_ORIGIN },
    });
    expect(res.statusCode).toBe(403);
  });
});

describe('sample library', () => {
  it('is visible to every account, marked as samples, and read-only', async () => {
    const { headers } = await guest();
    const member = await createTestUser(app, tdb.db, 'member');
    for (const h of [headers, member.headers]) {
      const list = await app.inject({ method: 'GET', url: '/documents', headers: h });
      expect(list.json()).toMatchObject({
        documents: [{ id: sampleId, isSample: true, isOwner: false }],
      });
      const del = await app.inject({ method: 'DELETE', url: `/documents/${sampleId}`, headers: h });
      expect(del.statusCode).toBe(403);
    }
  });

  it('answers questions about the samples with a local model', async () => {
    const { headers } = await guest();
    const res = await askLocal(headers);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      model: { tier: 'local', name: 'qwen3-4b', provider: 'lmstudio' },
      quota: null,
      found: true,
    });
  });
});

describe('upload limits', () => {
  async function upload(h: Record<string, string>, name: string, size = 2000) {
    const pdf = Buffer.concat([
      Buffer.from('%PDF-1.7\n'),
      Buffer.alloc(size, 32),
      Buffer.from(name),
    ]);
    const { payload, headers } = multipartFile(name, 'application/pdf', pdf);
    return app.inject({
      method: 'POST',
      url: '/documents',
      payload,
      headers: { ...headers, ...h },
    });
  }

  it('caps how many documents a guest keeps and how large they are', async () => {
    const { headers } = await guest();
    for (const n of ['a', 'b', 'c'])
      expect((await upload(headers, `${n}.pdf`)).statusCode).toBe(201);
    const fourth = await upload(headers, 'd.pdf');
    expect(fourth.statusCode).toBe(403);
    expect(fourth.json()).toMatchObject({ error: { code: 'document_limit' } });

    const other = await guest();
    const big = await upload(other.headers, 'big.pdf', 6 * 1024 * 1024);
    expect(big.statusCode).toBe(413);
  });

  it('caps uploads per day, so delete-and-reupload cannot loop', async () => {
    app = await makeApp({ demo: (d) => ({ ...d, member: { ...d.member, uploadsPerDay: 2 } }) });
    const member: TestUser = await createTestUser(app, tdb.db, 'member');
    for (const n of ['a', 'b']) {
      const res = await upload(member.headers, `${n}.pdf`);
      const { id } = res.json<{ id: string }>();
      await member.inject({ method: 'DELETE', url: `/documents/${id}` });
    }
    const third = await upload(member.headers, 'c.pdf');
    expect(third.statusCode).toBe(429);
  });
});

describe('cloud model quotas', () => {
  it('meters cloud answers per account and leaves the local model unlimited', async () => {
    clock = new Date('2026-11-24T23:00:00Z'); // close to midnight, inside the idle timeout
    app = await makeApp({ demo: (d) => ({ ...d, guest: { ...d.guest, cloudPerDay: 2 } }) });
    const { headers } = await guest();
    const first = await ask(headers, 'cloud');
    expect(first.json()).toMatchObject({
      model: { tier: 'cloud' },
      quota: { limit: 2, used: 1, remaining: 1, resetsAt: '2026-11-25T00:00:00.000Z' },
    });
    expect((await ask(headers, 'cloud')).statusCode).toBe(200);
    const third = await ask(headers, 'cloud');
    expect(third.statusCode).toBe(429);
    expect(third.json()).toMatchObject({ error: { code: 'quota_exceeded', scope: 'user' } });

    for (let i = 0; i < 5; i++) expect((await askLocal(headers)).statusCode).toBe(200);

    // A new UTC day resets the quota.
    clock = new Date('2026-11-25T00:00:01Z');
    expect((await ask(headers, 'cloud')).statusCode).toBe(200);
  });

  it('limits a network across many guest accounts', async () => {
    app = await makeApp({ demo: (d) => ({ ...d, cloud: { ...d.cloud, perIpPerDay: 3 } }) });
    for (let i = 0; i < 3; i++)
      expect((await ask((await guest()).headers, 'cloud')).statusCode).toBe(200);
    const res = await ask((await guest()).headers, 'cloud');
    expect(res.json()).toMatchObject({ error: { code: 'quota_exceeded', scope: 'ip' } });
  });

  it('stops everyone at the global daily request and token budgets', async () => {
    app = await makeApp({ demo: (d) => ({ ...d, cloud: { ...d.cloud, globalPerDay: 1 } }) });
    expect((await ask((await guest()).headers, 'cloud')).statusCode).toBe(200);
    const member = await createTestUser(app, tdb.db, 'member');
    const res = await ask(member.headers, 'cloud');
    expect(res.json()).toMatchObject({ error: { scope: 'global' } });

    await tdb.truncate();
    sampleId = await addSample();
    app = await makeApp({
      demo: (d) => ({ ...d, cloud: { ...d.cloud, globalTokensPerDay: 10_000 } }),
    });
    await tdb.db.insert(usageEvents).values({
      kind: 'cloud_answer',
      status: 'succeeded',
      inputTokens: 9_000,
      outputTokens: 1_500,
      createdAt: clock,
    });
    const over = await ask((await guest()).headers, 'cloud');
    expect(over.json()).toMatchObject({ error: { scope: 'tokens' } });
  });

  it('limits bursts per minute', async () => {
    app = await makeApp({ demo: (d) => ({ ...d, cloud: { ...d.cloud, perUserPerMinute: 2 } }) });
    const member = await createTestUser(app, tdb.db, 'member');
    await ask(member.headers, 'cloud');
    await ask(member.headers, 'cloud');
    expect((await ask(member.headers, 'cloud')).json()).toMatchObject({
      error: { scope: 'burst' },
    });
    clock = new Date(clock.getTime() + 61_000);
    expect((await ask(member.headers, 'cloud')).statusCode).toBe(200);
  });

  it('cannot be overshot by parallel requests', async () => {
    app = await makeApp({ demo: (d) => ({ ...d, member: { ...d.member, cloudPerDay: 3 } }) });
    const members = await Promise.all(
      ['a', 'b', 'c', 'd', 'e', 'f'].map((n) => createTestUser(app, tdb.db, n)),
    );
    // One account, 8 simultaneous requests: the in-flight rule admits only one at a time.
    const results = await Promise.all(
      Array.from({ length: 8 }, () => ask(members[0]?.headers ?? {}, 'cloud')),
    );
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
    // Many accounts at once against a global limit of 4.
    await tdb.db.delete(usageEvents);
    app = await makeApp({ demo: (d) => ({ ...d, cloud: { ...d.cloud, globalPerDay: 4 } }) });
    const many = await Promise.all(members.map((m) => ask(m.headers, 'cloud')));
    expect(many.filter((r) => r.statusCode === 200)).toHaveLength(4);
  });

  it('does not charge failed provider calls and records token usage', async () => {
    app = await makeApp({
      cloudLlm: new FakeLlmProvider({
        respond: () => {
          throw new LlmError('overloaded', true);
        },
      }),
    });
    const { headers } = await guest();
    expect((await ask(headers, 'cloud')).statusCode).toBe(503);
    const rows = await tdb.db.select().from(usageEvents);
    expect(rows).toMatchObject([{ kind: 'cloud_answer', status: 'failed' }]);

    app = await makeApp();
    const ok = await ask(headers, 'cloud');
    expect(ok.json()).toMatchObject({ quota: { used: 1 } });
    const settled = (await tdb.db.select().from(usageEvents)).find((r) => r.status === 'succeeded');
    expect(settled?.inputTokens).toBeGreaterThan(0);
  });

  it('reports the cloud model as unavailable without an API key', async () => {
    app = await makeApp({ cloudLlm: null });
    const { headers } = await guest();
    expect((await ask(headers, 'cloud')).statusCode).toBe(503);
    const models = await app.inject({ method: 'GET', url: '/models', headers });
    expect(models.json()).toMatchObject({
      models: [
        { tier: 'local', name: 'your computer', available: true, quota: null },
        { tier: 'cloud', available: false, quota: null },
      ],
    });
  });

  it('lists the remaining cloud quota for the picker', async () => {
    const { headers } = await guest();
    await ask(headers, 'cloud');
    const res = await app.inject({ method: 'GET', url: '/models', headers });
    expect(res.json()).toMatchObject({
      models: [
        { tier: 'local' },
        { tier: 'cloud', available: true, quota: { limit: 5, remaining: 4 } },
      ],
    });
  });
});

describe('guest cleanup', () => {
  it('deletes expired guests with their documents and files, and nothing else', async () => {
    const { headers } = await guest();
    const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(100, 32)]);
    const { payload, headers: mp } = multipartFile('g.pdf', 'application/pdf', pdf);
    await app.inject({
      method: 'POST',
      url: '/documents',
      payload,
      headers: { ...mp, ...headers },
    });
    const member = await createTestUser(app, tdb.db, 'member');
    expect(storage.objects.size).toBe(2); // sample + guest upload
    const guestId = (await tdb.db.select({ id: users.id }).from(users)).find(
      (u) => u.id !== member.id,
    )?.id;
    const logRow = { question: 'q', embeddingModel: 'fake', topK: 1 };
    await tdb.db.insert(queryLogs).values([
      { ...logRow, userId: guestId ?? '' },
      { ...logRow, userId: member.id },
    ]);

    const early = await pruneExpiredGuests({ db: tdb.db, storage, now: () => clock });
    expect(early.guests).toBe(0);

    clock = new Date(clock.getTime() + testDemoLimits.guest.ttlMs + 1000);
    const result = await pruneExpiredGuests({ db: tdb.db, storage, now: () => clock });
    expect(result).toEqual({ guests: 1, documents: 1, storageErrors: 0 });
    expect(storage.objects.size).toBe(1);
    const remaining = await tdb.db.select({ id: users.id }).from(users);
    expect(remaining).toEqual([{ id: member.id }]);
    expect((await tdb.db.select().from(documents)).map((d) => d.id)).toEqual([sampleId]);
    // The guest's questions go with the account; other users' stay.
    const logs = await tdb.db.select({ userId: queryLogs.userId }).from(queryLogs);
    expect(logs).toEqual([{ userId: member.id }]);
  });

  it('keeps a guest whose files could not be deleted, to retry later', async () => {
    const { headers } = await guest();
    const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(100, 32)]);
    const { payload, headers: mp } = multipartFile('g.pdf', 'application/pdf', pdf);
    await app.inject({
      method: 'POST',
      url: '/documents',
      payload,
      headers: { ...mp, ...headers },
    });
    storage.delete = () => Promise.reject(new Error('s3 down'));
    clock = new Date(clock.getTime() + testDemoLimits.guest.ttlMs + 1000);
    const result = await pruneExpiredGuests({ db: tdb.db, storage, now: () => clock });
    expect(result).toEqual({ guests: 0, documents: 0, storageErrors: 1 });
    expect(await tdb.db.select().from(users)).toHaveLength(1);
  });

  it('deletes sign-in and usage records older than the retention period', async () => {
    const day = 24 * 3_600_000;
    const old = new Date(clock.getTime() - (EVENT_RETENTION_DAYS + 1) * day);
    const recent = new Date(clock.getTime() - day);
    await tdb.db.insert(authEvents).values([
      { type: 'login_success', ip: '192.0.2.1', createdAt: old },
      { type: 'login_success', ip: '192.0.2.2', createdAt: recent },
    ]);
    await tdb.db.insert(usageEvents).values([
      { kind: 'upload', status: 'succeeded', ip: '192.0.2.1', createdAt: old },
      { kind: 'upload', status: 'succeeded', ip: '192.0.2.2', createdAt: recent },
    ]);
    const removed = await pruneOldEvents(tdb.db, clock);
    expect(removed).toEqual({ authEvents: 1, usageEvents: 1 });
    const ips = (await tdb.db.select({ ip: authEvents.ip }).from(authEvents)).map((r) => r.ip);
    expect(ips).not.toContain('192.0.2.1');
    const usage = await tdb.db.select({ ip: usageEvents.ip }).from(usageEvents);
    expect(usage.map((r) => r.ip)).toEqual(['192.0.2.2']);
  });
});
