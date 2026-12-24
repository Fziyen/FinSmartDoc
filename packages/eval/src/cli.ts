/**
 * Evaluation CLI.
 *   corpus    render corpus/source/*.yaml to corpus/files/
 *   validate  check corpus + golden set (exit 1 on errors)
 *   review    validate and write golden/REVIEW.md
 *   embed     build/extend the embedding cache with Voyage (needs VOYAGE_API_KEY)
 *   retrieval run the retrieval suite [--variant baseline] [--embedder cached|fake] [--out dir]
 *   answer    run the answer suite [--variant baseline] [--reps 3] [--pilot] [--ids a,b] [--no-judge]
 *   judge-check  known-negative checks for the judge
 *   calibrate compare human labels with the judge [--labels file] [--run dir]
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { generateCorpus } from './corpus/generate.js';
import {
  createEmbedCacheBuilder,
  createEvalEmbedder,
  embedderConfigFromEnv,
  type EmbedderMode,
} from './embedders.js';
import {
  DEFAULT_INGEST_SETTINGS,
  resolveRelevance,
  startEvalEnvironment,
} from './harness/environment.js';
import { VOYAGE_FREE_TIER, fillEmbeddingCache } from './harness/fill-cache.js';
import { OllamaLlmProvider } from '@finsmartdoc/core';
import { CALIBRATION_TARGET, compareLabels, loadLabels, loadRows } from './judge/calibrate.js';
import { OllamaJudge, judgeSelfCheck } from './judge/judge.js';
import {
  PILOT_QUESTION_IDS,
  calibrationTemplate,
  renderAnswerSummary,
  runAnswerSuite,
} from './suites/answer.js';
import { renderSummary, runRetrievalSuite } from './suites/retrieval.js';
import { renderReview } from './golden/review.js';
import { REVIEW_PATH } from './golden/schema.js';
import { validateGolden, type ValidationReport } from './golden/validate.js';

function printReport(report: ValidationReport): void {
  const total = report.questions.length;
  const answerable = report.questions.filter((q) => q.answerable).length;
  console.log(
    `${total} questions (${answerable} answerable) over ${report.corpus.length} documents`,
  );
  for (const [category, n] of Object.entries(report.counts)) {
    console.log(
      `  ${category.padEnd(14)} fi ${String(n.fi).padStart(2)}  en ${String(n.en).padStart(2)}`,
    );
  }
  for (const w of report.warnings) console.log(`warning: ${w}`);
  for (const e of report.errors) console.error(`error:   ${e}`);
  console.log(
    report.errors.length === 0 ? '✓ golden set is valid' : `✗ ${report.errors.length} errors`,
  );
}

async function main(command: string | undefined): Promise<number> {
  switch (command) {
    case 'corpus': {
      const files = await generateCorpus();
      console.log(`wrote ${files.length} corpus files`);
      return 0;
    }
    case 'validate': {
      const report = await validateGolden();
      printReport(report);
      return report.errors.length === 0 ? 0 : 1;
    }
    case 'review': {
      const report = await validateGolden();
      printReport(report);
      await writeFile(REVIEW_PATH, renderReview(report));
      console.log(`wrote ${REVIEW_PATH}`);
      return report.errors.length === 0 ? 0 : 1;
    }
    case 'embed':
      return embed(process.argv.slice(3).filter((a) => a !== '--'));
    case 'answer':
      return answer(process.argv.slice(3).filter((a) => a !== '--'));
    case 'judge-check':
      return judgeCheck();
    case 'calibrate':
      return calibrate(process.argv.slice(3).filter((a) => a !== '--'));
    case 'retrieval':
      return retrieval(process.argv.slice(3).filter((a) => a !== '--'));
    default:
      console.error(
        'usage: tsx src/cli.ts <corpus|validate|review|embed|retrieval|answer|judge-check|calibrate>',
      );
      return 2;
  }
}

const RUNS_DIR = fileURLToPath(new URL('../runs/', import.meta.url));

async function validOrExit(): Promise<ValidationReport | null> {
  const report = await validateGolden();
  if (report.errors.length > 0) {
    printReport(report);
    return null;
  }
  return report;
}

async function embed(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: {
      rpm: { type: 'string', default: String(VOYAGE_FREE_TIER.rpm) },
      tpm: { type: 'string', default: String(VOYAGE_FREE_TIER.tpm) },
    },
  });
  const limits = { rpm: Number(values.rpm), tpm: Number(values.tpm) };
  const report = await validOrExit();
  if (!report) return 1;
  const cache = await createEmbedCacheBuilder(embedderConfigFromEnv());
  console.log(
    `cache ${cache.path}: ${cache.size} entries; limits ${limits.rpm} rpm, ${limits.tpm} tpm`,
  );

  const { requests, tokens } = await fillEmbeddingCache(
    cache,
    report.corpus,
    report.questions,
    DEFAULT_INGEST_SETTINGS,
    limits,
  );
  console.log(`filled cache: ${requests} requests, ${tokens} tokens; ${cache.size} entries`);

  // Verify: a real ingestion run must now be all cache hits.
  const hitsBefore = cache.stats.embedded;
  const env = await startEvalEnvironment(report, cache, DEFAULT_INGEST_SETTINGS);
  await env.stop();
  if (cache.stats.embedded !== hitsBefore) {
    console.error('ingestion needed texts the cache builder did not predict; cache was extended');
  }
  await cache.save();
  console.log('commit packages/eval/cache/ so CI can run the retrieval suite offline');
  return 0;
}

async function retrieval(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: {
      variant: { type: 'string', default: 'baseline' },
      embedder: { type: 'string', default: 'cached' },
      out: { type: 'string' },
    },
  });
  if (values.embedder !== 'cached' && values.embedder !== 'fake') {
    throw new Error('--embedder must be cached or fake');
  }
  const mode: EmbedderMode = values.embedder;
  if (!/^(baseline|v\d+|[a-z0-9-]+)$/.test(values.variant)) throw new Error('invalid --variant');

  const report = await validOrExit();
  if (!report) return 1;
  const embedder = await createEvalEmbedder(mode, embedderConfigFromEnv());
  const outDir =
    values.out ?? `${RUNS_DIR}retrieval${mode === 'fake' ? '-fake' : ''}/${values.variant}`;

  const env = await startEvalEnvironment(report, embedder, DEFAULT_INGEST_SETTINGS);
  try {
    const relevance = await resolveRelevance(env, report.questions, report.resolved);
    const { summary } = await runRetrievalSuite({
      env,
      embedder,
      questions: report.questions,
      relevance,
      variant: values.variant,
      ingest: DEFAULT_INGEST_SETTINGS,
      outDir,
    });
    console.log(renderSummary(summary));
    console.log(`wrote ${outDir}`);
  } finally {
    await env.stop();
  }
  return 0;
}

const CALIBRATION_DIR = fileURLToPath(new URL('../calibration/', import.meta.url));

function localModels() {
  const host = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';
  return {
    host,
    answerModel: process.env.EVAL_LLM_MODEL || 'qwen3.5:4b',
    judgeModel: process.env.EVAL_JUDGE_MODEL || 'qwen3.5:4b',
  };
}

async function judgeCheck(): Promise<number> {
  const { host, judgeModel } = localModels();
  const failures = await judgeSelfCheck(new OllamaJudge({ host, model: judgeModel }));
  if (failures.length === 0) {
    console.log(`✓ ${judgeModel} passed all known-negative checks`);
    return 0;
  }
  for (const f of failures) console.error(`✗ ${f}`);
  return 1;
}

async function answer(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: {
      variant: { type: 'string', default: 'baseline' },
      reps: { type: 'string', default: '3' },
      pilot: { type: 'boolean', default: false },
      ids: { type: 'string' },
      'no-judge': { type: 'boolean', default: false },
    },
  });
  const report = await validOrExit();
  if (!report) return 1;
  const ids = values.pilot ? PILOT_QUESTION_IDS : values.ids?.split(',').map((s) => s.trim());
  const questions = ids ? report.questions.filter((q) => ids.includes(q.id)) : report.questions;
  if (ids && questions.length !== ids.length) throw new Error('unknown question id in --ids');
  const variant = values.pilot && values.variant === 'baseline' ? 'pilot' : values.variant;
  const reps = Number(values.reps);

  const { host, answerModel, judgeModel } = localModels();
  const llm = new OllamaLlmProvider({ host, model: answerModel, numCtx: 8192 });
  const judge = values['no-judge'] ? null : new OllamaJudge({ host, model: judgeModel });
  const embedder = await createEvalEmbedder('cached', embedderConfigFromEnv());
  const outDir = `${RUNS_DIR}answer/${variant}`;

  console.log(
    `answer model ${answerModel}, judge ${judge?.model ?? 'none'}: ${questions.length} questions × ${reps} reps`,
  );
  const env = await startEvalEnvironment(report, embedder, DEFAULT_INGEST_SETTINGS);
  try {
    const relevance = await resolveRelevance(env, report.questions, report.resolved);
    const { rows, summary } = await runAnswerSuite({
      env,
      embedder,
      llm,
      judge,
      questions,
      relevance,
      variant,
      reps,
      outDir,
      log: (m) => {
        console.log(m);
      },
    });
    console.log(renderAnswerSummary(summary));
    console.log(`wrote ${outDir}`);
    if (values.pilot) {
      const labelsPath = `${CALIBRATION_DIR}${variant}-labels.yaml`;
      await mkdir(CALIBRATION_DIR, { recursive: true });
      await writeFile(labelsPath, calibrationTemplate(rows, `runs/answer/${variant}`));
      console.log(`wrote calibration template ${labelsPath}`);
    }
  } finally {
    await env.stop();
  }
  return 0;
}

async function calibrate(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: {
      labels: { type: 'string', default: `${CALIBRATION_DIR}pilot-labels.yaml` },
      run: { type: 'string', default: `${RUNS_DIR}answer/pilot` },
    },
  });
  const result = compareLabels(
    await loadLabels(values.labels),
    await loadRows(`${values.run}/results.jsonl`),
  );
  const pct = (x: number) => (Number.isNaN(x) ? '–' : `${(x * 100).toFixed(0)}%`);
  console.log(`${result.labelled} labelled answers`);
  for (const [name, a] of [
    ['correctness', result.correctness],
    ['faithfulness', result.faithfulness],
  ] as const) {
    console.log(
      `${name}: agreement ${pct(a.agreement)} (n=${a.n}); on clear cases ${pct(a.clearAgreement)} (n=${a.clearN})`,
    );
    for (const d of a.disagreements)
      console.log(`  ${d.id} rep ${d.rep}: you "${d.human}", judge "${d.judge}"`);
  }
  console.log(
    result.trusted
      ? `✓ judge reaches the ${pct(CALIBRATION_TARGET)} target on clear cases`
      : `✗ judge is below the ${pct(CALIBRATION_TARGET)} target on clear cases; treat judge metrics as indicative only`,
  );
  return 0;
}

process.exitCode = await main(process.argv[2]);
