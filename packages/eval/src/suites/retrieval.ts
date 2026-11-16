import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { retrieve, type RankedChunk } from '@finsmartdoc/core';
import { categoryOf, type Question } from '../golden/schema.js';
import type { EvalEnvironment, IngestSettings } from '../harness/environment.js';
import {
  questionGrade,
  rankingScores,
  type QuestionRelevance,
  type RankingScores,
} from '../metrics/ranking.js';
import { bootstrapCI, percentile, type ConfidenceInterval } from '../metrics/stats.js';

export const RETRIEVAL_METRICS = [
  { id: 'recall_at_10', label: 'recall@10', kind: 'float', scale: 1 },
  { id: 'recall_at_5', label: 'recall@5', kind: 'float', scale: 1 },
  { id: 'mrr_at_10', label: 'MRR@10', kind: 'float', scale: 1 },
  { id: 'ndcg_at_10', label: 'nDCG@10', kind: 'float', scale: 1 },
  { id: 'hit_at_1', label: 'hit@1', kind: 'binary' },
] as const;
export type RetrievalMetricId = (typeof RETRIEVAL_METRICS)[number]['id'];

export interface RetrievalSettings {
  topK: number;
  candidates: number;
  rrfK: number;
}

/** Production retrieval defaults, except topK 10 so that @10 metrics can be computed. */
export const DEFAULT_RETRIEVAL_SETTINGS: RetrievalSettings = { topK: 10, candidates: 40, rrfK: 60 };

export interface RetrievalRow {
  prompt_id: string;
  prompt: string;
  tags: string[];
  status: 'ok';
  grade: RankingScores;
  model: string;
  latency_s: number;
  meta: {
    language: string;
    retrieved: {
      rank: number;
      chunkId: string;
      document: string;
      location: string;
      grade: number;
      vectorRank: number | null;
      textRank: number | null;
      score: number;
    }[];
    gold: { doc: string; quote: string }[];
  };
}

export interface Breakdown {
  n: number;
  metrics: Record<RetrievalMetricId, ConfidenceInterval>;
}

export interface RetrievalSummary {
  suite: 'retrieval';
  variant: string;
  createdAt: string;
  embeddingModel: string;
  settings: RetrievalSettings & IngestSettings;
  corpus: { documents: number; chunks: number; ingestMs: number };
  questions: number;
  overall: Breakdown;
  byLanguage: Record<string, Breakdown>;
  byCategory: Record<string, Breakdown>;
  latencyMs: { p50: number; p95: number };
  worst: { id: string; question: string; ndcg_at_10: number; recall_at_10: number }[];
}

export interface RunRetrievalOptions {
  env: EvalEnvironment;
  embedder: Parameters<typeof retrieve>[0]['embedder'];
  questions: readonly Question[];
  relevance: ReadonlyMap<string, QuestionRelevance>;
  variant: string;
  settings?: RetrievalSettings;
  ingest: IngestSettings;
  /** Run directory, e.g. packages/eval/runs/retrieval/baseline. Replaced if it exists. */
  outDir?: string;
}

/**
 * Runs every answerable golden question through `retrieve()` (the same function the
 * API uses, design rule 3) and scores the ranking against the gold spans.
 */
export async function runRetrievalSuite(opts: RunRetrievalOptions): Promise<{
  rows: RetrievalRow[];
  summary: RetrievalSummary;
}> {
  const settings = opts.settings ?? DEFAULT_RETRIEVAL_SETTINGS;
  const titleById = new Map([...opts.env.documentIds].map(([slug, id]) => [id, slug]));
  const rows: RetrievalRow[] = [];

  for (const q of opts.questions) {
    if (!q.answerable) continue;
    const rel = opts.relevance.get(q.id);
    if (!rel) throw new Error(`${q.id}: no relevance resolved`);
    const result = await retrieve(
      { db: opts.env.db, embedder: opts.embedder },
      q.question,
      opts.env.user,
      settings,
    );
    const ranked = result.chunks.map((c) => c.chunkId);
    rows.push({
      prompt_id: q.id,
      prompt: q.question,
      tags: [categoryOf(q), q.language, ...q.tags.slice(1)],
      status: 'ok',
      grade: rankingScores(ranked, rel),
      model: result.embeddingModel,
      latency_s: (result.timings.embedMs + result.timings.searchMs) / 1000,
      meta: {
        language: q.language,
        retrieved: result.chunks.map((c, i) => ({
          rank: i + 1,
          chunkId: c.chunkId,
          document: titleById.get(c.documentId) ?? c.documentId,
          location: location(c),
          grade: questionGrade(rel, c.chunkId),
          vectorRank: c.vectorRank,
          textRank: c.textRank,
          score: c.score,
        })),
        gold: q.evidence,
      },
    });
  }

  const summary = summarize(rows, opts, settings);
  if (opts.outDir) await writeRun(opts.outDir, rows, summary);
  return { rows, summary };
}

function location(c: RankedChunk): string {
  if (c.pageNumber !== null) return `p. ${c.pageNumber}`;
  return c.sectionHeading ? `§ ${c.sectionHeading}` : '§ (intro)';
}

function breakdown(rows: readonly RetrievalRow[]): Breakdown {
  const metrics = Object.fromEntries(
    RETRIEVAL_METRICS.map((m) => [m.id, bootstrapCI(rows.map((r) => r.grade[m.id]))]),
  ) as Breakdown['metrics'];
  return { n: rows.length, metrics };
}

function groupBy(
  rows: readonly RetrievalRow[],
  key: (r: RetrievalRow) => string,
): Record<string, Breakdown> {
  const groups = new Map<string, RetrievalRow[]>();
  for (const r of rows) groups.set(key(r), [...(groups.get(key(r)) ?? []), r]);
  return Object.fromEntries([...groups].sort().map(([k, v]) => [k, breakdown(v)]));
}

function summarize(
  rows: RetrievalRow[],
  opts: RunRetrievalOptions,
  settings: RetrievalSettings,
): RetrievalSummary {
  const latencies = rows.map((r) => r.latency_s * 1000);
  return {
    suite: 'retrieval',
    variant: opts.variant,
    createdAt: new Date().toISOString(),
    embeddingModel: opts.embedder.model,
    settings: { ...settings, ...opts.ingest },
    corpus: {
      documents: opts.env.documentIds.size,
      chunks: opts.env.chunkCount,
      ingestMs: opts.env.ingestMs,
    },
    questions: rows.length,
    overall: breakdown(rows),
    byLanguage: groupBy(rows, (r) => r.meta.language),
    byCategory: groupBy(rows, (r) => r.tags[0] ?? 'unknown'),
    latencyMs: {
      p50: Math.round(percentile(latencies, 50)),
      p95: Math.round(percentile(latencies, 95)),
    },
    worst: [...rows]
      .sort(
        (a, b) =>
          a.grade.ndcg_at_10 - b.grade.ndcg_at_10 || a.grade.recall_at_10 - b.grade.recall_at_10,
      )
      .slice(0, 8)
      .map((r) => ({
        id: r.prompt_id,
        question: r.prompt,
        ndcg_at_10: r.grade.ndcg_at_10,
        recall_at_10: r.grade.recall_at_10,
      })),
  };
}

// ---------------------------------------------------------------------------
// Output: results.jsonl + traces/ (eval report schema) + summary.json + summary.md
// ---------------------------------------------------------------------------

async function writeRun(
  outDir: string,
  rows: RetrievalRow[],
  summary: RetrievalSummary,
): Promise<void> {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(join(outDir, 'traces'), { recursive: true });
  await writeFile(
    join(outDir, 'results.jsonl'),
    rows.map((r) => JSON.stringify(r)).join('\n') + '\n',
  );
  for (const r of rows) {
    await writeFile(
      join(outDir, 'traces', `${r.prompt_id}_rep0.json`),
      JSON.stringify(trace(r), null, 2),
    );
  }
  await writeFile(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
  await writeFile(join(outDir, 'summary.md'), renderSummary(summary));
  // Metric declarations for the eval report builder (flow dir = parent of the variant).
  await writeFile(
    join(outDir, '..', '_state.json'),
    JSON.stringify(
      {
        metrics: RETRIEVAL_METRICS,
        perf_fields: [{ id: 'latency_s', label: 'latency', unit: 's' }],
      },
      null,
      2,
    ) + '\n',
  );
}

function trace(r: RetrievalRow): { role: string; content: string; name?: string }[] {
  const table = r.meta.retrieved
    .map(
      (c) =>
        `${c.rank}. [grade ${c.grade}] ${c.document} ${c.location}  (vector ${c.vectorRank ?? '–'}, text ${c.textRank ?? '–'})`,
    )
    .join('\n');
  const gold = r.meta.gold.map((g) => `- ${g.doc}: "${g.quote}"`).join('\n');
  return [
    { role: 'user', content: r.prompt },
    { role: 'tool_call', name: 'retrieve', content: JSON.stringify({ query: r.prompt }, null, 2) },
    { role: 'tool_result', name: 'retrieve', content: table },
    {
      role: 'assistant',
      content: `Gold evidence:\n${gold}\n\nScores: ${(Object.entries(r.grade) as [string, number][])
        .map(([k, v]) => `${k} ${v.toFixed(3)}`)
        .join(', ')}`,
    },
  ];
}

const pct = (x: number) => (Number.isNaN(x) ? '–' : (x * 100).toFixed(1));

function metricCells(b: Breakdown): string {
  return RETRIEVAL_METRICS.map((m) => {
    const ci = b.metrics[m.id];
    return `${pct(ci.mean)} (${pct(ci.low)}–${pct(ci.high)})`;
  }).join(' | ');
}

export function renderSummary(s: RetrievalSummary): string {
  const header = `| Group | n | ${RETRIEVAL_METRICS.map((m) => m.label).join(' | ')} |`;
  const sep = `|---|---|${RETRIEVAL_METRICS.map(() => '---').join('|')}|`;
  const row = (name: string, b: Breakdown) => `| ${name} | ${b.n} | ${metricCells(b)} |`;
  return [
    `# Retrieval eval: ${s.variant}`,
    '',
    `Embedding model \`${s.embeddingModel}\` · ${s.questions} answerable questions · ${s.corpus.documents} documents, ${s.corpus.chunks} chunks · ` +
      `topK ${s.settings.topK}, candidates ${s.settings.candidates}, RRF k ${s.settings.rrfK} · chunk target ${s.settings.chunking.targetChars} chars, ` +
      `context header ${s.settings.contextHeader ? 'on' : 'off'}`,
    '',
    'Scores are percentages with 95% bootstrap confidence intervals.',
    '',
    header,
    sep,
    row('**overall**', s.overall),
    ...Object.entries(s.byLanguage).map(([k, b]) => row(`lang: ${k}`, b)),
    ...Object.entries(s.byCategory).map(([k, b]) => row(k, b)),
    '',
    `Retrieval latency: p50 ${s.latencyMs.p50} ms, p95 ${s.latencyMs.p95} ms (reported only, never gated).`,
    '',
    '## Weakest questions (by nDCG@10)',
    '',
    '| Question | nDCG@10 | recall@10 |',
    '|---|---|---|',
    ...s.worst.map(
      (w) =>
        `| ${w.id}: ${w.question.replace(/\|/g, '\\|')} | ${pct(w.ndcg_at_10)} | ${pct(w.recall_at_10)} |`,
    ),
    '',
  ].join('\n');
}
