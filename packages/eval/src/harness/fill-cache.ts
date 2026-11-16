import { chunkDocument, embeddingInput } from '@finsmartdoc/core';
import type { Question } from '../golden/schema.js';
import type { ParsedCorpusDoc } from '../golden/validate.js';
import type { CachedEmbeddingProvider } from './cached-embedder.js';
import type { IngestSettings } from './environment.js';

export interface RateLimits {
  /** Requests per minute allowed by the provider account. */
  rpm: number;
  /** Tokens per minute allowed by the provider account. */
  tpm: number;
}

/** Voyage limits for accounts without a payment method. */
export const VOYAGE_FREE_TIER: RateLimits = { rpm: 3, tpm: 10_000 };

/**
 * The exact texts ingestion will embed for the corpus: same parser output, chunker
 * and embedding-input header. Filling the cache with these first means the later
 * ingestion run is all cache hits.
 */
export function corpusEmbeddingTexts(
  corpus: readonly ParsedCorpusDoc[],
  settings: IngestSettings,
): string[] {
  return corpus.flatMap(({ doc, units }) =>
    chunkDocument(units, settings.chunking).chunks.map((c) =>
      embeddingInput(c, doc.title, settings.contextHeader),
    ),
  );
}

/** Conservative token estimate (Finnish uses more tokens per character than English). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3);
}

/** Splits texts into requests that stay under a token budget. */
export function tokenBudgetBatches(
  texts: readonly string[],
  maxTokens: number,
  maxItems = 128,
): string[][] {
  const out: string[][] = [];
  let current: string[] = [];
  let tokens = 0;
  for (const text of texts) {
    const t = estimateTokens(text);
    if (current.length > 0 && (tokens + t > maxTokens || current.length >= maxItems)) {
      out.push(current);
      current = [];
      tokens = 0;
    }
    current.push(text);
    tokens += t;
  }
  if (current.length > 0) out.push(current);
  return out;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function isRateLimited(err: unknown): boolean {
  return err instanceof Error && /HTTP 429/.test(err.message);
}

/**
 * Fills the cache with every corpus chunk and golden question, in token-budgeted
 * batches paced to the account's rate limits. Retries a request after a 429.
 */
export async function fillEmbeddingCache(
  cache: CachedEmbeddingProvider,
  corpus: readonly ParsedCorpusDoc[],
  questions: readonly Question[],
  settings: IngestSettings,
  limits: RateLimits,
  log: (message: string) => void = console.log,
): Promise<{ requests: number; tokens: number }> {
  // Stay a little under the token limit, and never send one request larger than it.
  const budget = Math.floor(limits.tpm * 0.8);
  const jobs: { kind: 'document' | 'query'; texts: string[] }[] = [
    ...tokenBudgetBatches(corpusEmbeddingTexts(corpus, settings), budget).map((texts) => ({
      kind: 'document' as const,
      texts,
    })),
    ...tokenBudgetBatches(
      questions.map((q) => q.question),
      budget,
    ).map((texts) => ({ kind: 'query' as const, texts })),
  ];

  let requests = 0;
  let tokens = 0;
  for (const [i, job] of jobs.entries()) {
    const before = cache.stats.embedded;
    for (let attempt = 1; ; attempt++) {
      try {
        const result =
          job.kind === 'document'
            ? await cache.embedDocuments(job.texts)
            : await cache.embedQueries(job.texts);
        tokens += result.usage.tokens;
        const sent = cache.stats.embedded - before;
        if (sent > 0) {
          requests++;
          log(
            `batch ${i + 1}/${jobs.length} (${job.kind}): embedded ${sent} texts, ${result.usage.tokens} tokens`,
          );
          // Pace by whichever limit is tighter for this request.
          const waitMs = Math.max(60_000 / limits.rpm, (result.usage.tokens / limits.tpm) * 60_000);
          if (i < jobs.length - 1) await sleep(Math.ceil(waitMs) + 500);
        } else {
          log(`batch ${i + 1}/${jobs.length} (${job.kind}): all ${job.texts.length} cached`);
        }
        break;
      } catch (err) {
        if (!isRateLimited(err) || attempt >= 5) throw err;
        log(`rate limited; waiting 60 s before retry ${attempt}/4`);
        await sleep(60_000);
      }
    }
    await cache.save(); // keep progress if a later batch fails
  }
  return { requests, tokens };
}
