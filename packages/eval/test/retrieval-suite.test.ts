import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EMBEDDING_DIMENSIONS } from '@finsmartdoc/db';
import { FakeEmbeddingProvider } from '@finsmartdoc/core';
import { corpusEmbeddingTexts } from '../src/harness/fill-cache.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { validateGolden, type ValidationReport } from '../src/golden/validate.js';
import {
  DEFAULT_INGEST_SETTINGS,
  resolveRelevance,
  startEvalEnvironment,
  type EvalEnvironment,
} from '../src/harness/environment.js';
import type { QuestionRelevance } from '../src/metrics/ranking.js';
import {
  runRetrievalSuite,
  type RetrievalRow,
  type RetrievalSummary,
} from '../src/suites/retrieval.js';

/**
 * End-to-end: fresh pgvector container → real ingestion of the corpus → retrieval
 * suite. Uses the fake (lexical) embedder, so the numbers check the wiring, not
 * semantic quality.
 */
let report: ValidationReport;
let env: EvalEnvironment;
let relevance: Map<string, QuestionRelevance>;
let rows: RetrievalRow[];
let summary: RetrievalSummary;
let outDir: string;
const embeddedDocumentTexts: string[] = [];

beforeAll(async () => {
  report = await validateGolden();
  const fake = new FakeEmbeddingProvider({ dimensions: EMBEDDING_DIMENSIONS });
  // Records what ingestion embeds, to check the cache builder predicts exactly that.
  const embedder: typeof fake = Object.assign(Object.create(fake) as typeof fake, {
    embedDocuments: (texts: readonly string[]) => {
      embeddedDocumentTexts.push(...texts);
      return fake.embedDocuments(texts);
    },
  });
  env = await startEvalEnvironment(report, embedder, DEFAULT_INGEST_SETTINGS);
  relevance = await resolveRelevance(env, report.questions, report.resolved);
  outDir = join(await mkdtemp(join(tmpdir(), 'eval-run-')), 'retrieval', 'baseline');
  ({ rows, summary } = await runRetrievalSuite({
    env,
    embedder,
    questions: report.questions,
    relevance,
    variant: 'baseline',
    ingest: DEFAULT_INGEST_SETTINGS,
    outDir,
  }));
}, 180_000);

afterAll(async () => {
  await env.stop();
});

describe('retrieval suite (fake embedder)', () => {
  it('ingests the whole corpus', () => {
    expect(env.documentIds.size).toBe(report.corpus.length);
    expect(env.chunkCount).toBeGreaterThan(100);
  });

  it('finds at least one relevant chunk for every gold span', () => {
    const answerable = report.questions.filter((q) => q.answerable);
    expect(relevance.size).toBe(answerable.length);
    for (const q of answerable) {
      expect(relevance.get(q.id)?.spans).toHaveLength(q.evidence.length);
    }
  });

  it('cache builder predicts exactly the texts ingestion embeds (no CI cache misses)', () => {
    expect(new Set(corpusEmbeddingTexts(report.corpus, DEFAULT_INGEST_SETTINGS))).toEqual(
      new Set(embeddedDocumentTexts),
    );
  });

  it('scores every answerable question with metrics in [0, 1]', () => {
    expect(rows).toHaveLength(report.questions.filter((q) => q.answerable).length);
    for (const r of rows) {
      for (const v of Object.values(r.grade)) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
      expect(r.meta.retrieved.length).toBeLessThanOrEqual(10);
    }
  });

  it('keeps lexical retrieval working (guards full-text search regressions)', () => {
    expect(summary.byCategory.factoid?.metrics.recall_at_10.mean).toBeGreaterThanOrEqual(0.9);
  });

  it('shows the fake embedder cannot match across languages (the eval can tell)', () => {
    expect(summary.byCategory['cross-lingual']?.metrics.recall_at_10.mean).toBeLessThan(0.5);
  });

  it('recomputes the headline from raw rows', () => {
    const meanNdcg = rows.reduce((s, r) => s + r.grade.ndcg_at_10, 0) / rows.length;
    expect(summary.overall.metrics.ndcg_at_10.mean).toBeCloseTo(meanNdcg, 12);
  });

  it('writes results.jsonl, one trace per question, summaries and metric declarations', async () => {
    const lines = (await readFile(join(outDir, 'results.jsonl'), 'utf8')).trim().split('\n');
    expect(lines).toHaveLength(rows.length);
    const first = JSON.parse(lines[0] ?? '{}') as RetrievalRow;
    expect(first).toMatchObject({ status: 'ok', model: 'fake-hash-v1' });
    expect(Object.keys(first.grade)).toEqual(
      expect.arrayContaining(['recall_at_10', 'mrr_at_10', 'ndcg_at_10', 'hit_at_1']),
    );
    expect(await readdir(join(outDir, 'traces'))).toHaveLength(rows.length);
    expect(JSON.parse(await readFile(join(outDir, 'summary.json'), 'utf8'))).toMatchObject({
      suite: 'retrieval',
      questions: rows.length,
    });
    expect(await readFile(join(outDir, 'summary.md'), 'utf8')).toContain('| **overall** |');
    const state = JSON.parse(await readFile(join(outDir, '..', '_state.json'), 'utf8')) as {
      metrics: { id: string }[];
    };
    expect(state.metrics[0]?.id).toBe('recall_at_10');
  });
});
