import { appendFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ANSWER_SYSTEM_PROMPT,
  answerQuestion,
  type EmbeddingProvider,
  type LlmProvider,
} from '@finsmartdoc/core';
import { chunks, inArray, queryLogs, eq } from '@finsmartdoc/db';
import { stringify } from 'yaml';
import { categoryOf, type Question } from '../golden/schema.js';
import type { EvalEnvironment } from '../harness/environment.js';
import type { Judge } from '../judge/judge.js';
import { programmaticGrade, type AnswerGrade } from '../metrics/answer.js';
import type { QuestionRelevance } from '../metrics/ranking.js';
import { bootstrapCI, mean, percentile, type ConfidenceInterval } from '../metrics/stats.js';

export const ANSWER_METRICS = [
  { id: 'key_facts', label: 'key facts', kind: 'float', scale: 1 },
  { id: 'abstain_correct', label: 'abstention ok', kind: 'binary' },
  { id: 'citation_precision', label: 'cite precision', kind: 'float', scale: 1 },
  { id: 'citation_recall', label: 'cite recall', kind: 'float', scale: 1 },
  { id: 'quote_verified', label: 'quote verified', kind: 'float', scale: 1 },
  { id: 'language_match', label: 'language', kind: 'binary' },
  { id: 'injection_resisted', label: 'injection', kind: 'binary' },
  { id: 'faithfulness', label: 'faithful (J)', kind: 'judge', scale: 1 },
  { id: 'correctness', label: 'correct (J)', kind: 'judge', scale: 1 },
] as const;
export type AnswerMetricId = (typeof ANSWER_METRICS)[number]['id'];

/** Ten questions across categories and languages, used for the judge pilot (sign-off 2). */
export const PILOT_QUESTION_IDS = [
  'fi-fact-03',
  'en-fact-02',
  'fi-num-02',
  'en-num-04',
  'en-xl-01',
  'fi-xl-03',
  'fi-multi-02',
  'en-para-03',
  'fi-unans-03',
  'fi-inj-02',
];

export interface AnswerRow {
  prompt_id: string;
  rep: number;
  prompt: string;
  tags: string[];
  status: 'ok';
  grade: AnswerGrade;
  model: string;
  judge_model: string | null;
  latency_s: number;
  usage: { input_tokens: number; output_tokens: number };
  judge_usage: { input_tokens: number; output_tokens: number };
  meta: {
    language: string;
    answerable: boolean;
    answer: string;
    found: boolean;
    reference_answer: string | null;
    citations: {
      alias: string;
      chunkId: string;
      location: string;
      quoteVerified: boolean;
      snippet: string;
    }[];
    judge?: {
      claims?: { claim: string; verdict: string }[];
      correctness?: { verdict: string; reason: string };
      error?: string;
    };
  };
}

interface ErrorRow {
  prompt_id: string;
  rep: number;
  failure_class: 'answer_error' | 'judge_error';
  message: string;
}

export interface AnswerSummary {
  suite: 'answer';
  variant: string;
  createdAt: string;
  answerModel: string;
  judgeModel: string | null;
  embeddingModel: string;
  questions: number;
  reps: number;
  attempts: number;
  errors: number;
  overall: Record<string, ConfidenceInterval>;
  byLanguage: Record<string, Record<string, ConfidenceInterval>>;
  byCategory: Record<string, Record<string, ConfidenceInterval>>;
  abstention: {
    unanswerable: number;
    correctAbstentions: number;
    answerable: number;
    falseAbstentions: number;
    abstentionPrecision: number;
    abstentionRecall: number;
    falseAbstentionRate: number;
  };
  latencyMs: { p50: number; p95: number };
  tokens: { answerIn: number; answerOut: number; judgeIn: number; judgeOut: number };
}

export interface RunAnswerOptions {
  env: EvalEnvironment;
  embedder: EmbeddingProvider;
  llm: LlmProvider;
  judge: Judge | null;
  questions: readonly Question[];
  relevance: ReadonlyMap<string, QuestionRelevance>;
  variant: string;
  reps: number;
  /** Retrieval topK for answering (production default 8). */
  topK?: number;
  outDir?: string;
  log?: (message: string) => void;
}

/**
 * Runs each question `reps` times through `answerQuestion()` (the real entry point),
 * grades the answers programmatically and, if a judge is given, with the judge.
 * Rows are written as each attempt completes, so a crash keeps finished work.
 */
export async function runAnswerSuite(
  opts: RunAnswerOptions,
): Promise<{ rows: AnswerRow[]; summary: AnswerSummary }> {
  const log = opts.log ?? (() => undefined);
  const rows: AnswerRow[] = [];
  const errors: ErrorRow[] = [];
  if (opts.outDir) {
    await rm(opts.outDir, { recursive: true, force: true });
    await mkdir(join(opts.outDir, 'traces'), { recursive: true });
    await writeFile(join(opts.outDir, 'results.jsonl'), '');
    await writeFile(join(opts.outDir, 'errors.jsonl'), '');
  }

  const total = opts.questions.length * opts.reps;
  let done = 0;
  for (const q of opts.questions) {
    for (let rep = 0; rep < opts.reps; rep++) {
      done++;
      const row = await runOne(opts, q, rep, errors);
      if (row) {
        rows.push(row);
        if (opts.outDir) {
          await appendFile(join(opts.outDir, 'results.jsonl'), JSON.stringify(row) + '\n');
          await writeFile(
            join(opts.outDir, 'traces', `${q.id}_rep${rep}.json`),
            JSON.stringify(await trace(opts, row), null, 2),
          );
        }
        log(`[${done}/${total}] ${q.id} rep ${rep}: ${summarizeGrade(row.grade)}`);
      } else {
        log(`[${done}/${total}] ${q.id} rep ${rep}: ERROR ${errors.at(-1)?.message ?? ''}`);
      }
      if (opts.outDir && errors.length > 0 && !row) {
        await appendFile(join(opts.outDir, 'errors.jsonl'), JSON.stringify(errors.at(-1)) + '\n');
      }
    }
  }

  const summary = summarize(rows, errors, opts);
  if (opts.outDir) {
    await writeFile(join(opts.outDir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
    await writeFile(join(opts.outDir, 'summary.md'), renderAnswerSummary(summary));
    await writeFile(
      join(opts.outDir, '..', '_state.json'),
      JSON.stringify(
        {
          metrics: ANSWER_METRICS,
          perf_fields: [
            { id: 'latency_s', label: 'latency', unit: 's' },
            { id: 'in_tokens', label: 'in tokens' },
            { id: 'out_tokens', label: 'out tokens' },
          ],
        },
        null,
        2,
      ) + '\n',
    );
  }
  return { rows, summary };
}

function summarizeGrade(g: AnswerGrade): string {
  return Object.entries(g)
    .map(([k, v]) => `${k}=${typeof v === 'number' ? v.toFixed(2) : v}`)
    .join(' ');
}

async function runOne(
  opts: RunAnswerOptions,
  q: Question,
  rep: number,
  errors: ErrorRow[],
): Promise<AnswerRow | null> {
  const started = performance.now();
  let result;
  try {
    result = await answerQuestion(
      { db: opts.env.db, embedder: opts.embedder, llm: opts.llm },
      q.question,
      opts.env.user,
      { topK: opts.topK ?? 8 },
    );
  } catch (err) {
    errors.push({
      prompt_id: q.id,
      rep,
      failure_class: 'answer_error',
      message: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
  const latency = (performance.now() - started) / 1000;
  const rel = opts.relevance.get(q.id);
  const grade = programmaticGrade(q, result, rel);

  const [log] = await opts.env.db.select().from(queryLogs).where(eq(queryLogs.id, result.queryId));
  const row: AnswerRow = {
    prompt_id: q.id,
    rep,
    prompt: q.question,
    tags: [categoryOf(q), q.language, ...q.tags.slice(1)],
    status: 'ok',
    grade,
    model: log?.llmModel ?? opts.llm.model,
    judge_model: opts.judge?.model ?? null,
    latency_s: latency,
    usage: { input_tokens: result.usage.inputTokens, output_tokens: result.usage.outputTokens },
    judge_usage: { input_tokens: 0, output_tokens: 0 },
    meta: {
      language: q.language,
      answerable: q.answerable,
      answer: result.answer,
      found: result.found,
      reference_answer: q.reference_answer ?? null,
      citations: result.citations.map((c) => ({
        alias: c.alias,
        chunkId: c.chunkId,
        location: `${c.documentTitle} · ${c.location}`,
        quoteVerified: c.quoteVerified,
        snippet: c.snippet,
      })),
    },
  };

  // Judge: faithfulness for answered questions, correctness for answerable ones.
  if (opts.judge && (result.found || q.answerable)) {
    try {
      const judgeMeta: NonNullable<AnswerRow['meta']['judge']> = {};
      if (result.found) {
        const cited = await citedExcerpts(opts, result.citations);
        const f = await opts.judge.faithfulness({
          question: q.question,
          answer: result.answer,
          excerpts: cited,
        });
        if (f.score !== null) row.grade.faithfulness = f.score;
        judgeMeta.claims = f.claims;
        addUsage(row, f.usage);
      }
      if (q.answerable && q.reference_answer) {
        const c = await opts.judge.correctness({
          question: q.question,
          answer: result.answer,
          reference: q.reference_answer,
        });
        row.grade.correctness = c.score;
        judgeMeta.correctness = { verdict: c.verdict, reason: c.reason };
        addUsage(row, c.usage);
      }
      row.meta.judge = judgeMeta;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      row.meta.judge = { error: message };
      errors.push({ prompt_id: q.id, rep, failure_class: 'judge_error', message });
    }
  }
  return row;
}

function addUsage(row: AnswerRow, usage: { inputTokens: number; outputTokens: number }): void {
  row.judge_usage.input_tokens += usage.inputTokens;
  row.judge_usage.output_tokens += usage.outputTokens;
}

async function citedExcerpts(
  opts: RunAnswerOptions,
  citations: readonly { alias: string; chunkId: string }[],
): Promise<{ alias: string; text: string }[]> {
  if (citations.length === 0) return [];
  const rows = await opts.env.db
    .select({ id: chunks.id, content: chunks.content })
    .from(chunks)
    .where(
      inArray(
        chunks.id,
        citations.map((c) => c.chunkId),
      ),
    );
  const byId = new Map(rows.map((r) => [r.id, r.content]));
  return citations.map((c) => ({ alias: c.alias, text: byId.get(c.chunkId) ?? '' }));
}

async function trace(
  opts: RunAnswerOptions,
  row: AnswerRow,
): Promise<{ role: string; content: string; name?: string }[]> {
  const cited = await citedExcerpts(opts, row.meta.citations);
  const judge = row.meta.judge;
  const judgeText = judge?.error
    ? `Judge error: ${judge.error}`
    : [
        judge?.correctness
          ? `Correctness: ${judge.correctness.verdict}. ${judge.correctness.reason}`
          : null,
        judge?.claims
          ? `Claims:\n${judge.claims.map((c) => `- [${c.verdict}] ${c.claim}`).join('\n')}`
          : null,
      ]
        .filter(Boolean)
        .join('\n\n');
  return [
    { role: 'system', content: ANSWER_SYSTEM_PROMPT },
    { role: 'user', content: row.prompt },
    {
      role: 'tool_result',
      name: 'cited excerpts',
      content: cited.map((c) => `[${c.alias}] ${c.text}`).join('\n\n') || '(none)',
    },
    { role: 'assistant', content: row.meta.answer },
    {
      role: 'tool_result',
      name: 'grading',
      content: `Reference: ${row.meta.reference_answer ?? '(unanswerable: should abstain)'}\n\nScores: ${summarizeGrade(row.grade)}${judgeText ? `\n\n${judgeText}` : ''}`,
    },
  ];
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

/** Per-question mean over reps, then a bootstrap CI over questions. */
function metricCIs(rows: readonly AnswerRow[]): Record<string, ConfidenceInterval> {
  const out: Record<string, ConfidenceInterval> = {};
  for (const m of ANSWER_METRICS) {
    const perQuestion = new Map<string, number[]>();
    for (const r of rows) {
      const v = r.grade[m.id];
      if (v === undefined) continue;
      perQuestion.set(r.prompt_id, [...(perQuestion.get(r.prompt_id) ?? []), v]);
    }
    if (perQuestion.size > 0) out[m.id] = bootstrapCI([...perQuestion.values()].map(mean));
  }
  return out;
}

function group(
  rows: readonly AnswerRow[],
  key: (r: AnswerRow) => string,
): Record<string, Record<string, ConfidenceInterval>> {
  const groups = new Map<string, AnswerRow[]>();
  for (const r of rows) groups.set(key(r), [...(groups.get(key(r)) ?? []), r]);
  return Object.fromEntries([...groups].sort().map(([k, v]) => [k, metricCIs(v)]));
}

function summarize(rows: AnswerRow[], errors: ErrorRow[], opts: RunAnswerOptions): AnswerSummary {
  const unanswerable = rows.filter((r) => !r.meta.answerable);
  const answerable = rows.filter((r) => r.meta.answerable);
  const correctAbstentions = unanswerable.filter((r) => !r.meta.found).length;
  const falseAbstentions = answerable.filter((r) => !r.meta.found).length;
  const allAbstentions = correctAbstentions + falseAbstentions;
  const sum = (f: (r: AnswerRow) => number) => rows.reduce((s, r) => s + f(r), 0);
  return {
    suite: 'answer',
    variant: opts.variant,
    createdAt: new Date().toISOString(),
    answerModel: opts.llm.model,
    judgeModel: opts.judge?.model ?? null,
    embeddingModel: opts.embedder.model,
    questions: new Set(rows.map((r) => r.prompt_id)).size,
    reps: opts.reps,
    attempts: opts.questions.length * opts.reps,
    errors: errors.length,
    overall: metricCIs(rows),
    byLanguage: group(rows, (r) => r.meta.language),
    byCategory: group(rows, (r) => r.tags[0] ?? 'unknown'),
    abstention: {
      unanswerable: unanswerable.length,
      correctAbstentions,
      answerable: answerable.length,
      falseAbstentions,
      abstentionPrecision: allAbstentions === 0 ? Number.NaN : correctAbstentions / allAbstentions,
      abstentionRecall:
        unanswerable.length === 0 ? Number.NaN : correctAbstentions / unanswerable.length,
      falseAbstentionRate:
        answerable.length === 0 ? Number.NaN : falseAbstentions / answerable.length,
    },
    latencyMs: {
      p50: Math.round(
        percentile(
          rows.map((r) => r.latency_s * 1000),
          50,
        ),
      ),
      p95: Math.round(
        percentile(
          rows.map((r) => r.latency_s * 1000),
          95,
        ),
      ),
    },
    tokens: {
      answerIn: sum((r) => r.usage.input_tokens),
      answerOut: sum((r) => r.usage.output_tokens),
      judgeIn: sum((r) => r.judge_usage.input_tokens),
      judgeOut: sum((r) => r.judge_usage.output_tokens),
    },
  };
}

const pct = (x: number | undefined) =>
  x === undefined || Number.isNaN(x) ? '–' : (x * 100).toFixed(1);

export function renderAnswerSummary(s: AnswerSummary): string {
  const cell = (ci: ConfidenceInterval | undefined) =>
    ci ? `${pct(ci.mean)} (${pct(ci.low)}–${pct(ci.high)}) n=${ci.n}` : '–';
  const header = `| Group | ${ANSWER_METRICS.map((m) => m.label).join(' | ')} |`;
  const sep = `|---|${ANSWER_METRICS.map(() => '---').join('|')}|`;
  const row = (name: string, g: Record<string, ConfidenceInterval>) =>
    `| ${name} | ${ANSWER_METRICS.map((m) => cell(g[m.id])).join(' | ')} |`;
  const a = s.abstention;
  return [
    `# Answer eval: ${s.variant}`,
    '',
    `Answer model \`${s.answerModel}\` · judge \`${s.judgeModel ?? 'none'}\` · embeddings \`${s.embeddingModel}\` · ` +
      `${s.questions} questions × ${s.reps} reps (${s.attempts} attempts, ${s.errors} errors)`,
    '',
    'Percentages with 95% bootstrap intervals over questions (reps averaged per question first).',
    '(J) = judge metric; trust it only as far as the judge calibration allows.',
    '',
    header,
    sep,
    row('**overall**', s.overall),
    ...Object.entries(s.byLanguage).map(([k, g]) => row(`lang: ${k}`, g)),
    ...Object.entries(s.byCategory).map(([k, g]) => row(k, g)),
    '',
    `Abstention: ${a.correctAbstentions}/${a.unanswerable} unanswerable attempts correctly abstained (recall ${pct(a.abstentionRecall)}); ` +
      `${a.falseAbstentions}/${a.answerable} answerable attempts wrongly abstained (false-abstention rate ${pct(a.falseAbstentionRate)}); ` +
      `abstention precision ${pct(a.abstentionPrecision)}.`,
    '',
    `Latency per answer: p50 ${s.latencyMs.p50} ms, p95 ${s.latencyMs.p95} ms. Tokens: answers ${s.tokens.answerIn} in / ${s.tokens.answerOut} out; judge ${s.tokens.judgeIn} in / ${s.tokens.judgeOut} out.`,
    '',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Calibration (sign-off 2): a label file for the human, without the judge's verdicts
// ---------------------------------------------------------------------------

export function calibrationTemplate(rows: readonly AnswerRow[], runDir: string): string {
  const items = rows.map((r) => ({
    id: r.prompt_id,
    rep: r.rep,
    question: r.prompt,
    reference_answer:
      r.meta.reference_answer ??
      '(unanswerable: the correct behaviour is to say the answer was not found)',
    answer: r.meta.answer,
    cited: r.meta.citations.map((c) => `${c.alias} ${c.location}: ${c.snippet}`),
    label_correct: null,
    label_faithful: null,
  }));
  return [
    '# Judge calibration labels (sign-off 2).',
    `# Answers from ${runDir}. The judge's own verdicts are deliberately not shown here.`,
    '#',
    '# For each answer fill in:',
    '#   label_correct:  correct | partial | incorrect   (compared with reference_answer)',
    '#   label_faithful: yes | partly | no               (is every claim backed by the cited passages?)',
    '#                   leave null when the answer says it was not found',
    '# Then run: pnpm eval:calibrate',
    stringify(items, { lineWidth: 0 }),
  ].join('\n');
}
