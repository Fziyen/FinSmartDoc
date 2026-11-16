/**
 * Reusable env schemas. Apps compose these in their own `env.ts` and parse
 * `process.env` once at startup; library code only ever sees the typed result.
 */
import { z } from 'zod';
import type { ChunkingOptions } from './chunking/chunker.js';
import type { EmbeddingProviderConfig } from './embedding/factory.js';

export const booleanFromEnv = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

export const embeddingEnvSchema = z.object({
  EMBEDDING_PROVIDER: z.enum(['voyage', 'fake']).default('voyage'),
  EMBEDDING_MODEL: z.string().min(1).default('voyage-4'),
  EMBEDDING_DIMENSIONS: z.coerce.number().int().positive().default(1024),
  EMBEDDING_BATCH_SIZE: z.coerce.number().int().min(1).max(1000).default(128),
  VOYAGE_API_KEY: z.string().optional(),
});
export type EmbeddingEnv = z.infer<typeof embeddingEnvSchema>;

export function toEmbeddingConfig(env: EmbeddingEnv): EmbeddingProviderConfig {
  if (env.EMBEDDING_PROVIDER === 'fake') {
    return { provider: 'fake', dimensions: env.EMBEDDING_DIMENSIONS };
  }
  if (!env.VOYAGE_API_KEY) {
    throw new Error('VOYAGE_API_KEY is required when EMBEDDING_PROVIDER=voyage');
  }
  return {
    provider: 'voyage',
    apiKey: env.VOYAGE_API_KEY,
    model: env.EMBEDDING_MODEL,
    dimensions: env.EMBEDDING_DIMENSIONS,
    batchSize: env.EMBEDDING_BATCH_SIZE,
  };
}

export const chunkingEnvSchema = z.object({
  CHUNK_TARGET_CHARS: z.coerce.number().int().positive().default(1200),
  CHUNK_MAX_CHARS: z.coerce.number().int().positive().default(1800),
  CHUNK_OVERLAP_CHARS: z.coerce.number().int().min(0).default(200),
  CHUNK_MIN_CHARS: z.coerce.number().int().positive().default(200),
  CHUNK_CONTEXT_HEADER: booleanFromEnv.default(true),
});
export type ChunkingEnv = z.infer<typeof chunkingEnvSchema>;

export function toChunkingOptions(env: ChunkingEnv): ChunkingOptions {
  return {
    targetChars: env.CHUNK_TARGET_CHARS,
    maxChars: env.CHUNK_MAX_CHARS,
    overlapChars: env.CHUNK_OVERLAP_CHARS,
    minChars: env.CHUNK_MIN_CHARS,
  };
}

/** Parses `source` with `schema`, throwing one readable error listing every problem. */
export function parseEnv<S extends z.ZodType>(
  schema: S,
  source: Record<string, string | undefined>,
  label: string,
): z.infer<S> {
  // Treat empty strings as unset, so `VOYAGE_API_KEY=` in .env behaves like a missing key.
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ''));
  const parsed = schema.safeParse(cleaned);
  if (!parsed.success) {
    throw new Error(`Invalid ${label} environment:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
