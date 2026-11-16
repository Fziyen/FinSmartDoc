/**
 * Evaluation CLI.
 *   corpus    render corpus/source/*.yaml to corpus/files/
 *   validate  check corpus + golden set (exit 1 on errors)
 *   review    validate and write golden/REVIEW.md
 *   embed     build/extend the embedding cache with Voyage (needs VOYAGE_API_KEY)
 *   retrieval run the retrieval suite [--variant baseline] [--embedder cached|fake] [--out dir]
 */
import { writeFile } from 'node:fs/promises';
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
    case 'retrieval':
      return retrieval(process.argv.slice(3).filter((a) => a !== '--'));
    default:
      console.error('usage: tsx src/cli.ts <corpus|validate|review|embed|retrieval>');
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

process.exitCode = await main(process.argv[2]);
