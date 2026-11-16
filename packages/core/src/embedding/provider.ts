/**
 * Embedding provider interface. Implementations: Voyage (default), fake (tests,
 * offline dev). The model name and dimensions come from env vars so models can be
 * swapped and benchmarked without code changes.
 */
export interface EmbeddingProvider {
  /** Stored in chunk_embeddings.model and query_logs. */
  readonly model: string;
  /** Must equal the vector(N) column size (EMBEDDING_DIMENSIONS). */
  readonly dimensions: number;
  /** Embeds chunk texts for storage. Returns vectors in input order. */
  embedDocuments(texts: readonly string[]): Promise<EmbeddingResult>;
  /** Embeds a search query. */
  embedQuery(text: string): Promise<EmbeddingResult>;
}

export interface EmbeddingResult {
  vectors: number[][];
  usage: { tokens: number };
}

export class EmbeddingError extends Error {
  /** True for rate limits, timeouts and 5xx: worth retrying the job. */
  readonly retryable: boolean;

  constructor(message: string, retryable: boolean, options?: ErrorOptions) {
    super(message, options);
    this.name = 'EmbeddingError';
    this.retryable = retryable;
  }
}

/** Splits `items` into batches of at most `size`. */
export function batches<T>(items: readonly T[], size: number): T[][] {
  if (size < 1) throw new RangeError('batch size must be >= 1');
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
