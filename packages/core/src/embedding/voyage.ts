import { VoyageAIClient, VoyageAIError, VoyageAITimeoutError } from 'voyageai';
import {
  EmbeddingError,
  batches,
  type EmbeddingProvider,
  type EmbeddingResult,
} from './provider.js';

export interface VoyageConfig {
  apiKey: string;
  /** e.g. "voyage-4" or "voyage-4-large". */
  model: string;
  /** 256 | 512 | 1024 | 2048 for the voyage-4 family. */
  dimensions: number;
  /** Texts per request. */
  batchSize: number;
}

/**
 * Voyage embeddings. Uses `inputType` "document" for chunks and "query" for
 * questions (Voyage prepends a retrieval prompt for each), and `outputDimension`
 * to match the database column.
 */
export class VoyageEmbeddingProvider implements EmbeddingProvider {
  readonly model: string;
  readonly dimensions: number;
  readonly #client: VoyageAIClient;
  readonly #batchSize: number;

  constructor(config: VoyageConfig) {
    this.model = config.model;
    this.dimensions = config.dimensions;
    this.#batchSize = config.batchSize;
    this.#client = new VoyageAIClient({ apiKey: config.apiKey });
  }

  async embedDocuments(texts: readonly string[]): Promise<EmbeddingResult> {
    const vectors: number[][] = [];
    let tokens = 0;
    for (const batch of batches(texts, this.#batchSize)) {
      const result = await this.#embed(batch, 'document');
      vectors.push(...result.vectors);
      tokens += result.usage.tokens;
    }
    return { vectors, usage: { tokens } };
  }

  embedQuery(text: string): Promise<EmbeddingResult> {
    return this.#embed([text], 'query');
  }

  /** Embeds many queries in batched requests (used to build eval caches). */
  async embedQueries(texts: readonly string[]): Promise<EmbeddingResult> {
    const vectors: number[][] = [];
    let tokens = 0;
    for (const batch of batches(texts, this.#batchSize)) {
      const result = await this.#embed(batch, 'query');
      vectors.push(...result.vectors);
      tokens += result.usage.tokens;
    }
    return { vectors, usage: { tokens } };
  }

  async #embed(input: string[], inputType: 'document' | 'query'): Promise<EmbeddingResult> {
    if (input.length === 0) return { vectors: [], usage: { tokens: 0 } };
    let response;
    try {
      response = await this.#client.embed({
        input,
        model: this.model,
        inputType,
        outputDimension: this.dimensions,
        // Fail loudly instead of silently embedding a truncated chunk.
        truncation: false,
      });
    } catch (err) {
      throw toEmbeddingError(err);
    }

    const data = [...(response.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    const vectors = data.map((d) => d.embedding ?? []);
    if (vectors.length !== input.length || vectors.some((v) => v.length !== this.dimensions)) {
      throw new EmbeddingError(
        `Voyage returned ${vectors.length} vectors (expected ${input.length} × ${this.dimensions} dims)`,
        false,
      );
    }
    return { vectors, usage: { tokens: response.usage?.totalTokens ?? 0 } };
  }
}

function toEmbeddingError(err: unknown): EmbeddingError {
  if (err instanceof VoyageAITimeoutError) {
    return new EmbeddingError('Voyage request timed out', true, { cause: err });
  }
  if (err instanceof VoyageAIError) {
    const status = err.statusCode ?? 0;
    const retryable = status === 429 || status >= 500 || status === 0;
    return new EmbeddingError(`Voyage request failed (HTTP ${status || 'n/a'})`, retryable, {
      cause: err,
    });
  }
  return new EmbeddingError('Voyage request failed', true, { cause: err });
}
