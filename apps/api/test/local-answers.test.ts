import { randomUUID } from 'node:crypto';
import { DEFAULT_CHUNKING_OPTIONS, FakeEmbeddingProvider, ingestDocument } from '@finsmartdoc/core';
import { EMBEDDING_DIMENSIONS, eq, queryLogs } from '@finsmartdoc/db';
import { startTestDatabase, type TestDatabase } from '@finsmartdoc/db/testing';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

let tdb: TestDatabase;
let app: FastifyInstance;
let clock: Date;
let alice: TestUser;
let mallory: TestUser;
const storage = new MemoryStorage();
const embedder = new FakeEmbeddingProvider({ dimensions: EMBEDDING_DIMENSIONS });

beforeAll(async () => {
  tdb = await startTestDatabase();
});
afterAll(async () => {
  await tdb.stop();
});

beforeEach(async () => {
  await tdb.truncate();
  clock = new Date('2026-11-24T12:00:00Z');
  app = await buildServer({
    db: tdb.db,
    storage,
    queue: new MemoryQueue(),
    embedder,
    cloudLlm: null,
    now: () => clock,
    config: {
      maxUploadBytes: 10 * 1024 * 1024,
      retrieval: { topK: 8, candidates: 40, rrfK: 60 },
      auth: testAuthConfig,
      rateLimits: testRateLimits,
      demo: testDemoLimits,
    },
  });
  alice = await createTestUser(app, tdb.db, 'alice');
  mallory = await createTestUser(app, tdb.db, 'mallory');
  const { payload, headers } = multipartFile(
    'lasku_fi.pdf',
    'application/pdf',
    await coreFixture('lasku_fi.pdf'),
  );
  const res = await alice.inject({ method: 'POST', url: '/documents', payload, headers });
  await ingestDocument({ db: tdb.db, storage, embedder }, res.json<{ id: string }>().id, {
    chunking: DEFAULT_CHUNKING_OPTIONS,
    contextHeader: true,
  });
});

interface Prepared {
  status: 'prompt' | 'answered';
  queryId: string;
  messages: { role: string; content: string }[];
  jsonSchema: Record<string, unknown>;
}

async function prepare(user: TestUser, question = 'Mikä on laskun eräpäivä?', extra: object = {}) {
  const res = await user.inject({
    method: 'POST',
    url: '/query/local/prepare',
    payload: { question, provider: 'ollama', model: 'qwen3:4b', ...extra },
  });
  return { res, body: res.json<Prepared>() };
}

function complete(user: TestUser, queryId: string, output: string) {
  return user.inject({
    method: 'POST',
    url: `/query/local/${queryId}/complete`,
    payload: {
      output,
      model: 'qwen3:4b',
      generateMs: 2500,
      usage: { inputTokens: 900, outputTokens: 60 },
    },
  });
}

const goodAnswer = (quote: string) =>
  JSON.stringify({
    found: true,
    answer: 'Eräpäivä on 14.12.2026 [C1].',
    citations: [{ chunk: 'C1', quote }],
  });

describe('local answers (prepare → browser → complete)', () => {
  it('returns the prompt and JSON schema, and logs the query as pending', async () => {
    const { res, body } = await prepare(alice);
    expect(res.statusCode).toBe(200);
    expect(body.status).toBe('prompt');
    expect(body.messages.map((m) => m.role)).toEqual(['system', 'user']);
    expect(body.messages[1]?.content).toContain('<excerpt id="C1"');
    expect(body.jsonSchema).toMatchObject({ type: 'object' });
    const [log] = await tdb.db.select().from(queryLogs);
    expect(log).toMatchObject({
      llmTier: 'local',
      llmProvider: 'ollama',
      llmModel: 'qwen3:4b',
      completedAt: null,
    });
  });

  it('validates the model output and its citations on the server', async () => {
    const { body } = await prepare(alice);
    // A verbatim line from the first excerpt, as a well-behaved model would quote.
    const first = /<excerpt id="C1"[^>]*>\n([\s\S]*?)\n<\/excerpt>/.exec(
      body.messages[1]?.content ?? '',
    );
    const quote =
      (first?.[1] ?? '')
        .split('\n')
        .find((l) => l.trim().length > 10)
        ?.trim() ?? '';
    // Small models wrap JSON in reasoning and code fences; that is tolerated.
    const raw = `<think>looking…</think>\n\`\`\`json\n${goodAnswer(quote)}\n\`\`\``;
    const res = await complete(alice, body.queryId, raw);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      model: { tier: 'local', name: 'qwen3:4b', provider: 'ollama' },
      found: true,
      citations: [{ alias: 'C1', quoteVerified: true }],
    });
    const [log] = await tdb.db.select().from(queryLogs).where(eq(queryLogs.id, body.queryId));
    expect(log).toMatchObject({
      generateMs: 2500,
      inputTokens: 900,
      outputTokens: 60,
      abstained: false,
    });
    expect(log?.completedAt).not.toBeNull();
  });

  it('drops citations to chunks that were not retrieved', async () => {
    const { body } = await prepare(alice);
    const output = JSON.stringify({
      found: true,
      answer: 'Made up [C99].',
      citations: [{ chunk: 'C99', quote: 'anything' }],
    });
    const res = await complete(alice, body.queryId, output);
    expect(res.json<{ citations: unknown[] }>().citations).toEqual([]);
  });

  it('rejects malformed output with 422 and logs the error', async () => {
    const { body } = await prepare(alice);
    const res = await complete(alice, body.queryId, 'Sure! The due date is soon.');
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ error: { code: 'invalid_model_output' } });
    const [log] = await tdb.db.select().from(queryLogs);
    expect(log?.error).toMatch(/JSON/);
    expect(log?.completedAt).not.toBeNull();
  });

  it('completes each query once, only for its owner, and only while fresh', async () => {
    const { body } = await prepare(alice);
    expect((await complete(mallory, body.queryId, goodAnswer('x'))).statusCode).toBe(404);
    expect((await complete(alice, body.queryId, goodAnswer('x'))).statusCode).toBe(200);
    expect((await complete(alice, body.queryId, goodAnswer('x'))).statusCode).toBe(409);
    expect((await complete(alice, randomUUID(), goodAnswer('x'))).statusCode).toBe(404);

    const late = await prepare(alice);
    clock = new Date(clock.getTime() + 11 * 60_000);
    // A new session clock is fine: the session idle timeout is 12 h.
    expect((await complete(alice, late.body.queryId, goodAnswer('x'))).statusCode).toBe(410);
  });

  it('abstains without a model call when nothing is retrieved', async () => {
    const { body } = await prepare(mallory);
    expect(body).toMatchObject({ status: 'answered', result: { found: false, citations: [] } });
  });

  it('records failures reported by the browser', async () => {
    const { body } = await prepare(alice);
    const res = await alice.inject({
      method: 'POST',
      url: `/query/local/${body.queryId}/fail`,
      payload: { error: "Couldn't reach http://localhost:1234", model: 'qwen3:4b' },
    });
    expect(res.statusCode).toBe(204);
    const [log] = await tdb.db.select().from(queryLogs);
    expect(log).toMatchObject({ error: "Couldn't reach http://localhost:1234" });
    expect((await complete(alice, body.queryId, goodAnswer('x'))).statusCode).toBe(409);
  });

  it('rejects unknown providers and oversized output', async () => {
    const bad = await prepare(alice, 'q', { provider: 'openai' });
    expect(bad.res.statusCode).toBe(400);
    const { body } = await prepare(alice);
    const huge = await complete(alice, body.queryId, 'x'.repeat(70 * 1024));
    expect([400, 413]).toContain(huge.statusCode);
  });
});
