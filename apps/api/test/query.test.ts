import {
  DEFAULT_CHUNKING_OPTIONS,
  FakeEmbeddingProvider,
  FakeLlmProvider,
  LlmError,
  LlmRefusalError,
  NOT_FOUND_MESSAGES,
  ingestDocument,
  type LlmProvider,
} from '@finsmartdoc/core';
import { EMBEDDING_DIMENSIONS, queryLogs } from '@finsmartdoc/db';
import { startTestDatabase, type TestDatabase } from '@finsmartdoc/db/testing';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
const storage = new MemoryStorage();
const embedder = new FakeEmbeddingProvider({ dimensions: EMBEDDING_DIMENSIONS });
const docIds: Record<string, string> = {};
let alice: TestUser;
let nobody: TestUser;
let mallory: TestUser;

async function appWith(llm: LlmProvider): Promise<FastifyInstance> {
  return buildServer({
    db: tdb.db,
    storage,
    queue: new MemoryQueue(),
    embedder,
    cloudLlm: llm,
    now: () => new Date(),
    config: {
      maxUploadBytes: 10 * 1024 * 1024,
      auth: testAuthConfig,
      rateLimits: testRateLimits,
      demo: testDemoLimits,
      retrieval: { topK: 8, candidates: 40, rrfK: 60 },
    },
  });
}

interface QueryBody {
  queryId: string;
  answer: string;
  found: boolean;
  citations: {
    alias: string;
    chunkId: string;
    documentTitle: string;
    location: string;
    snippet: string;
    quoteVerified: boolean;
    highlight: { charStart: number; charEnd: number };
  }[];
  timings: Record<string, number>;
}

beforeAll(async () => {
  tdb = await startTestDatabase();
  const app = await appWith(new FakeLlmProvider());
  alice = await createTestUser(app, tdb.db, 'alice');
  nobody = await createTestUser(app, tdb.db, 'nobody');
  mallory = await createTestUser(app, tdb.db, 'mallory');
  // Upload through the API, then run what the worker would run.
  for (const [name, mime] of [
    ['lasku_fi.pdf', 'application/pdf'],
    ['sopimus_fi.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ] as const) {
    const { payload, headers } = multipartFile(name, mime, await coreFixture(name));
    const res = await app.inject({
      method: 'POST',
      url: '/documents',
      payload,
      headers: { ...headers, ...alice.headers },
    });
    const { id } = res.json<{ id: string }>();
    docIds[name] = id;
    await ingestDocument({ db: tdb.db, storage, embedder }, id, {
      chunking: DEFAULT_CHUNKING_OPTIONS,
      contextHeader: true,
    });
  }
});
afterAll(async () => {
  await tdb.stop();
});

describe('POST /query', () => {
  it('returns an answer with citations (document, location, snippet)', async () => {
    const app = await appWith(new FakeLlmProvider());
    const res = await app.inject({
      headers: alice.headers,
      method: 'POST',
      url: '/query',
      payload: { question: 'Mikä on laskun eräpäivä?' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<QueryBody>();
    expect(body.found).toBe(true);
    expect(body.answer).toContain('[C1]');
    expect(body.citations[0]).toMatchObject({
      alias: 'C1',
      documentTitle: 'lasku_fi',
      quoteVerified: true,
    });
    expect(body.citations[0]?.location).toMatch(/^p\. \d+$/);
    expect(body.timings).toEqual({
      embedMs: expect.any(Number) as number,
      retrieveMs: expect.any(Number) as number,
      generateMs: expect.any(Number) as number,
      totalMs: expect.any(Number) as number,
    });
  });

  it('cites DOCX sections by heading and paragraph (restricted with documentIds)', async () => {
    const app = await appWith(new FakeLlmProvider());
    const res = await app.inject({
      headers: alice.headers,
      method: 'POST',
      url: '/query',
      // The invoice mentions the reminder fee too, so restrict to the contract.
      payload: {
        question: 'Paljonko huomautusmaksu on?',
        topK: 3,
        documentIds: [docIds['sopimus_fi.docx']],
      },
    });
    const citation = res.json<QueryBody>().citations[0];
    expect(citation?.documentTitle).toBe('sopimus_fi');
    expect(citation?.location).toBe('§ 3.2 Viivästyskorko, ¶ 1–2');
  });

  it('abstains with the exact sentence when the user has no matching documents', async () => {
    const llm = new FakeLlmProvider();
    const app = await appWith(llm);
    const res = await app.inject({
      method: 'POST',
      url: '/query',
      headers: nobody.headers,
      payload: { question: 'What is the payment term?' },
    });
    expect(res.json<QueryBody>()).toMatchObject({
      found: false,
      answer: NOT_FOUND_MESSAGES.en,
      citations: [],
    });
    expect(llm.calls).toHaveLength(0);
  });

  it('logs every query in query_logs', async () => {
    const app = await appWith(new FakeLlmProvider());
    const res = await app.inject({
      headers: alice.headers,
      method: 'POST',
      url: '/query',
      payload: { question: 'viivästyskorko' },
    });
    const { queryId } = res.json<QueryBody>();
    const rows = await tdb.db.select().from(queryLogs);
    expect(rows.some((r) => r.id === queryId && r.generateMs !== null)).toBe(true);
  });

  it('validates the request body', async () => {
    const app = await appWith(new FakeLlmProvider());
    for (const payload of [
      {},
      { question: '   ' },
      { question: 'x', topK: 0 },
      { question: 'x', documentIds: ['not-a-uuid'] },
    ]) {
      const res = await app.inject({
        method: 'POST',
        url: '/query',
        payload,
        headers: alice.headers,
      });
      expect(res.statusCode, JSON.stringify(payload)).toBe(400);
    }
  });

  it('maps a model refusal to 422 and an unavailable provider to 503', async () => {
    const refusing = await appWith(
      new FakeLlmProvider({
        respond: () => {
          throw new LlmRefusalError('cyber');
        },
      }),
    );
    const refused = await refusing.inject({
      headers: alice.headers,
      method: 'POST',
      url: '/query',
      payload: { question: 'laskun eräpäivä' },
    });
    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toMatchObject({ error: { code: 'refused' } });

    const down = await appWith(
      new FakeLlmProvider({
        respond: () => {
          throw new LlmError('LLM rate limit reached', true);
        },
      }),
    );
    const unavailable = await down.inject({
      headers: alice.headers,
      method: 'POST',
      url: '/query',
      payload: { question: 'laskun eräpäivä' },
    });
    expect(unavailable.statusCode).toBe(503);
  });
});

describe('GET /chunks/:id', () => {
  it('returns the cited chunk with its full page text, and the highlight points into it', async () => {
    const app = await appWith(new FakeLlmProvider());
    const query = await app.inject({
      headers: alice.headers,
      method: 'POST',
      url: '/query',
      payload: { question: 'Mikä on laskun eräpäivä?' },
    });
    const citation = query.json<QueryBody>().citations[0];
    if (!citation) throw new Error('no citation');

    const res = await app.inject({
      method: 'GET',
      url: `/chunks/${citation.chunkId}`,
      headers: alice.headers,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{
      chunk: { content: string; charStart: number; charEnd: number };
      unit: { kind: string; text: string };
    }>();
    expect(body.unit.kind).toBe('page');
    expect(body.unit.text.slice(body.chunk.charStart, body.chunk.charEnd)).toBe(body.chunk.content);
    expect(body.unit.text.slice(citation.highlight.charStart, citation.highlight.charEnd)).toBe(
      citation.snippet,
    );
  });

  it('cites spreadsheet rows and returns the sheet table for the viewer', async () => {
    const app = await appWith(new FakeLlmProvider());
    const carla = await createTestUser(app, tdb.db, 'carla');
    const { payload, headers } = multipartFile(
      'laskut_fi.xlsx',
      'application/octet-stream',
      await coreFixture('laskut_fi.xlsx'),
    );
    const created = await app.inject({
      method: 'POST',
      url: '/documents',
      payload,
      headers: { ...headers, ...carla.headers },
    });
    const { id } = created.json<{ id: string }>();
    await ingestDocument({ db: tdb.db, storage, embedder }, id, {
      chunking: DEFAULT_CHUNKING_OPTIONS,
      contextHeader: true,
    });

    const query = await app.inject({
      headers: carla.headers,
      method: 'POST',
      url: '/query',
      payload: { question: 'Mikä on laskun 2026-0142 eräpäivä?' },
    });
    expect(query.statusCode).toBe(200);
    const citation = query.json<{
      citations: (QueryBody['citations'][number] & {
        sheetName: string | null;
        rowStart: number | null;
        rowEnd: number | null;
      })[];
    }>().citations[0];
    if (!citation) throw new Error('no citation');
    expect(citation.sheetName).toBe('Laskut');
    expect(citation.location).toBe(`Laskut, rows ${citation.rowStart}–${citation.rowEnd}`);

    const res = await app.inject({
      method: 'GET',
      url: `/chunks/${citation.chunkId}`,
      headers: carla.headers,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{
      chunk: { charStart: number; charEnd: number; content: string; rowStart: number };
      unit: {
        kind: string;
        text: string;
        sheet: {
          name: string;
          columns: string[];
          rowNumbers: number[];
          rowOffsets: number[];
          rows: string[][];
        };
      };
    }>();
    expect(body.unit.kind).toBe('sheet');
    expect(body.unit.text.slice(body.chunk.charStart, body.chunk.charEnd)).toBe(body.chunk.content);
    const { sheet } = body.unit;
    expect(sheet.name).toBe('Laskut');
    expect(sheet.columns[0]).toBe('Laskunumero');
    expect(sheet.rows).toHaveLength(sheet.rowNumbers.length);
    // The chunk starts on a row line, and that row's number is the chunk's rowStart.
    const index = sheet.rowOffsets.indexOf(body.chunk.charStart);
    expect(sheet.rowNumbers[index]).toBe(body.chunk.rowStart);
  });

  it("returns 404 for another user's chunk", async () => {
    const app = await appWith(new FakeLlmProvider());
    const query = await app.inject({
      headers: alice.headers,
      method: 'POST',
      url: '/query',
      payload: { question: 'laskun eräpäivä' },
    });
    const chunkId = query.json<QueryBody>().citations[0]?.chunkId ?? '';
    const res = await app.inject({
      method: 'GET',
      url: `/chunks/${chunkId}`,
      headers: mallory.headers,
    });
    expect(res.statusCode).toBe(404);
  });
});
