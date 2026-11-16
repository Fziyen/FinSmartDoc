import {
  FakeEmbeddingProvider,
  VoyageEmbeddingProvider,
  type EmbeddingProvider,
} from '@finsmartdoc/core';
import { CachedEmbeddingProvider } from './harness/cached-embedder.js';

export type EmbedderMode = 'cached' | 'fake';

export interface EvalEmbedderConfig {
  model: string;
  dimensions: number;
  voyageApiKey?: string | undefined;
}

export function embedderConfigFromEnv(env: NodeJS.ProcessEnv = process.env): EvalEmbedderConfig {
  return {
    model: env.EMBEDDING_MODEL || 'voyage-4',
    dimensions: Number(env.EMBEDDING_DIMENSIONS || 1024),
    voyageApiKey: env.VOYAGE_API_KEY || undefined,
  };
}

/**
 * Embedder for eval runs.
 *  - cached (default): real Voyage vectors from the committed cache, read-only.
 *    A miss fails with instructions to run `pnpm eval:embed`.
 *  - fake: deterministic hashing, no cache, no key. Useful to check the pipeline;
 *    its scores say little about semantic retrieval.
 */
export async function createEvalEmbedder(
  mode: EmbedderMode,
  config: EvalEmbedderConfig,
): Promise<EmbeddingProvider & { save?: () => Promise<boolean> }> {
  if (mode === 'fake') return new FakeEmbeddingProvider({ dimensions: config.dimensions });
  return CachedEmbeddingProvider.open({
    model: config.model,
    dimensions: config.dimensions,
    mode: 'read-only',
  });
}

/** Read-write cache backed by Voyage, for `pnpm eval:embed`. */
export async function createEmbedCacheBuilder(
  config: EvalEmbedderConfig,
): Promise<CachedEmbeddingProvider> {
  if (!config.voyageApiKey) {
    throw new Error('VOYAGE_API_KEY is not set. Add it to .env to build the embedding cache.');
  }
  const inner = new VoyageEmbeddingProvider({
    apiKey: config.voyageApiKey,
    model: config.model,
    dimensions: config.dimensions,
    batchSize: 128,
  });
  return CachedEmbeddingProvider.open({
    model: config.model,
    dimensions: config.dimensions,
    inner,
    mode: 'read-write',
  });
}
