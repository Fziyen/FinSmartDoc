import { EMBEDDING_DIMENSIONS, documents, eq, queryLogs } from '@finsmartdoc/db';
import { startTestDatabase, type TestDatabase } from '@finsmartdoc/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_CHUNKING_OPTIONS } from '../src/chunking/chunker.js';
import { FakeEmbeddingProvider } from '../src/embedding/fake.js';
import { FakeLlmProvider } from '../src/generation/fake.js';
import { NOT_FOUND_MESSAGES } from '../src/generation/prompt.js';
import { LlmError } from '../src/generation/provider.js';
import { answerQuestion } from '../src/pipeline/answer.js';
import { ingestDocument } from '../src/pipeline/ingest.js';
import { userContextFor } from '../src/user-context.js';
import { FIXTURES, loadFixture, mimeFor } from './helpers.js';

let tdb: TestDatabase;
const embedder = new FakeEmbeddingProvider({ dimensions: EMBEDDING_DIMENSIONS });
const alice = userContextFor('alice');

beforeAll(async () => {
  tdb = await startTestDatabase();
  for (const fixture of [FIXTURES.laskuFiPdf, FIXTURES.sopimusFiDocx]) {
    const bytes = await loadFixture(fixture);
    const [row] = await tdb.db
      .insert(documents)
      .values({
        ownerId: 'alice',
        title: fixture,
        filename: fixture,
        mimeType: mimeFor(fixture),
        sizeBytes: bytes.byteLength,
        sha256: fixture,
        storageKey: fixture,
      })
      .returning({ id: documents.id });
    await ingestDocument(
      { db: tdb.db, storage: { get: () => Promise.resolve(bytes) }, embedder },
      row?.id ?? '',
      { chunking: DEFAULT_CHUNKING_OPTIONS, contextHeader: true },
    );
  }
});
afterAll(async () => {
  await tdb.stop();
});
beforeEach(async () => {
  await tdb.db.delete(queryLogs);
});

async function logRow(id: string) {
  const [row] = await tdb.db.select().from(queryLogs).where(eq(queryLogs.id, id));
  if (!row) throw new Error('query log missing');
  return row;
}

describe('answerQuestion', () => {
  it('answers with verified citations and logs timings, tokens and retrieval', async () => {
    const llm = new FakeLlmProvider();
    const result = await answerQuestion(
      { db: tdb.db, embedder, llm },
      'Mikä on laskun eräpäivä?',
      alice,
    );

    expect(result.found).toBe(true);
    expect(result.answer).toMatch(/\[C1\]$/);
    expect(result.citations).toHaveLength(1);
    expect(result.citations[0]).toMatchObject({
      alias: 'C1',
      documentTitle: FIXTURES.laskuFiPdf,
      quoteVerified: true,
    });
    expect(result.citations[0]?.location).toBe(`p. ${result.citations[0]?.pageNumber}`);

    // The model saw the excerpts under aliases, best first.
    expect(llm.calls[0]?.chunks[0]?.alias).toBe('C1');
    expect(llm.calls[0]?.question).toBe('Mikä on laskun eräpäivä?');

    const row = await logRow(result.queryId);
    expect(row).toMatchObject({
      userId: 'alice',
      question: 'Mikä on laskun eräpäivä?',
      queryLanguage: 'fi',
      topK: 8,
      embeddingModel: embedder.model,
      llmModel: llm.model,
      abstained: false,
      error: null,
      answer: result.answer,
    });
    for (const field of ['embedMs', 'retrieveMs', 'generateMs', 'totalMs'] as const) {
      expect(row[field]).toBeTypeOf('number');
    }
    expect(row.inputTokens).toBeGreaterThan(0);
    expect(row.outputTokens).toBeGreaterThan(0);
    expect(row.retrieved.length).toBeGreaterThan(0);
    expect(row.retrieved[0]).toMatchObject({ rank: 1, chunkId: result.citations[0]?.chunkId });
    expect(row.citations).toEqual([
      {
        chunkId: result.citations[0]?.chunkId,
        quote: result.citations[0]?.snippet,
        quoteVerified: true,
      },
    ]);
  });

  it('abstains without calling the LLM when nothing is retrieved', async () => {
    const llm = new FakeLlmProvider();
    const stranger = userContextFor('stranger');
    const result = await answerQuestion(
      { db: tdb.db, embedder, llm },
      'Mikä on laskun eräpäivä?',
      stranger,
    );

    expect(result).toMatchObject({ found: false, answer: NOT_FOUND_MESSAGES.fi, citations: [] });
    expect(llm.calls).toHaveLength(0);
    const row = await logRow(result.queryId);
    expect(row).toMatchObject({ abstained: true, llmModel: null, generateMs: null });
  });

  it('abstains in Swedish for a Swedish question', async () => {
    const llm = new FakeLlmProvider();
    const result = await answerQuestion(
      { db: tdb.db, embedder, llm },
      'När förfaller fakturan till betalning?',
      userContextFor('stranger'),
    );

    expect(result).toMatchObject({ found: false, answer: NOT_FOUND_MESSAGES.sv, citations: [] });
    expect(llm.calls).toHaveLength(0);
    expect(await logRow(result.queryId)).toMatchObject({ queryLanguage: 'sv', abstained: true });
  });

  it('passes through the model abstaining and logs it', async () => {
    const llm = new FakeLlmProvider({
      respond: () => ({ found: false, answer: NOT_FOUND_MESSAGES.en, citations: [] }),
    });
    const result = await answerQuestion(
      { db: tdb.db, embedder, llm },
      'What is the CEO’s favourite colour according to the invoice?',
      alice,
    );
    expect(result).toMatchObject({ found: false, answer: NOT_FOUND_MESSAGES.en, citations: [] });
    expect((await logRow(result.queryId)).abstained).toBe(true);
  });

  it('drops citations to excerpts that were not retrieved', async () => {
    const llm = new FakeLlmProvider({
      respond: (input) => ({
        found: true,
        answer: 'Viivästyskorko on korkolain mukainen [C1][C42].',
        citations: [
          { chunk: 'C1', quote: input.chunks[0]?.content.slice(0, 40) ?? '' },
          { chunk: 'C42', quote: 'made up' },
        ],
      }),
    });
    const result = await answerQuestion({ db: tdb.db, embedder, llm }, 'viivästyskorko', alice);
    expect(result.answer).toBe('Viivästyskorko on korkolain mukainen [C1].');
    expect(result.citations.map((c) => c.alias)).toEqual(['C1']);
  });

  it('logs the error and re-throws when generation fails', async () => {
    const llm = new FakeLlmProvider({
      respond: () => {
        throw new LlmError('LLM rate limit reached', true);
      },
    });
    await expect(
      answerQuestion({ db: tdb.db, embedder, llm }, 'Mikä on laskun eräpäivä?', alice),
    ).rejects.toThrow('LLM rate limit reached');

    const rows = await tdb.db.select().from(queryLogs);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ error: 'LLM rate limit reached', abstained: false });
    expect(rows[0]?.retrieved.length).toBeGreaterThan(0);
  });
});
