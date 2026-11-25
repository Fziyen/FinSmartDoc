import { sql, type Db } from '@finsmartdoc/db';
import type { EmbeddingProvider } from '../embedding/provider.js';
import { detectLanguage, type Language } from '../language/detect.js';
import { StageTimer, type Clock } from '../timing.js';
import type { UserContext } from '../user-context.js';
import { hybridSearchSql } from './sql.js';

export interface RetrievalDeps {
  db: Db;
  embedder: EmbeddingProvider;
  clock?: Clock;
}

export interface RetrievalOptions {
  /** Chunks returned. Default 8. */
  topK?: number;
  /** Candidates taken from each branch (vector, full-text) before fusion. Default 40. */
  candidates?: number;
  /** RRF constant k. Default 60. */
  rrfK?: number;
  /** Restrict to these documents (still access-filtered). */
  documentIds?: readonly string[];
}

export const DEFAULT_RETRIEVAL_OPTIONS = { topK: 8, candidates: 40, rrfK: 60 } as const;

// A type alias (not an interface) so it satisfies the Record<string, unknown> row constraint.
export type RankedChunk = {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  filename: string;
  unitId: string;
  /** DOCX heading path of the chunk's section; null for PDF pages. */
  headingPath: string[] | null;
  chunkIndex: number;
  pageNumber: number | null;
  sectionHeading: string | null;
  paragraphStart: number | null;
  paragraphEnd: number | null;
  /** XLSX sheet name of the chunk's sheet; null otherwise (and for CSV). */
  sheetName: string | null;
  /** Spreadsheet row range (1-based, inclusive); null for PDF/DOCX. */
  rowStart: number | null;
  rowEnd: number | null;
  charStart: number;
  charEnd: number;
  language: string;
  content: string;
  /** Fused RRF score (higher is better). */
  score: number;
  /** 1-based rank in the vector branch, null if not in its candidates. */
  vectorRank: number | null;
  /** 1-based rank in the full-text branch, null if not in its candidates. */
  textRank: number | null;
  /** Cosine distance to the query (0 = identical), null if not a vector candidate. */
  vectorDistance: number | null;
};

export interface RetrievalResult {
  chunks: RankedChunk[];
  queryLanguage: Language;
  embeddingModel: string;
  timings: { embedMs: number; searchMs: number };
  usage: { embeddingTokens: number };
}

/**
 * Hybrid retrieval: pgvector cosine similarity + Postgres full-text search,
 * merged with reciprocal rank fusion, filtered by access inside SQL.
 *
 * Its only inputs are the arguments (no env, no HTTP layer), so the phase 2
 * evaluation harness can call it directly.
 */
export async function retrieve(
  deps: RetrievalDeps,
  query: string,
  user: UserContext,
  options: RetrievalOptions = {},
): Promise<RetrievalResult> {
  const topK = options.topK ?? DEFAULT_RETRIEVAL_OPTIONS.topK;
  const candidates = Math.max(options.candidates ?? DEFAULT_RETRIEVAL_OPTIONS.candidates, topK);
  const rrfK = options.rrfK ?? DEFAULT_RETRIEVAL_OPTIONS.rrfK;
  assertPositiveInt({ topK, candidates, rrfK });

  const queryText = query.trim();
  const timer = new StageTimer<'embed' | 'search'>(deps.clock);
  const queryLanguage = detectLanguage(queryText).language;

  if (!queryText) {
    return {
      chunks: [],
      queryLanguage,
      embeddingModel: deps.embedder.model,
      timings: { embedMs: 0, searchMs: 0 },
      usage: { embeddingTokens: 0 },
    };
  }

  const embedded = await timer.time('embed', () => deps.embedder.embedQuery(queryText));
  const queryVector = embedded.vectors[0];
  if (queryVector?.length !== deps.embedder.dimensions) {
    throw new Error('Embedding provider returned no query vector');
  }

  const chunks = await timer.time('search', () =>
    deps.db.transaction(async (tx) => {
      // Filtered HNSW scans can return fewer than LIMIT rows; iterative scans keep
      // searching until enough rows pass the filter (pgvector >= 0.8).
      await tx.execute(sql`SET LOCAL hnsw.iterative_scan = relaxed_order`);
      await tx.execute(sql.raw(`SET LOCAL hnsw.ef_search = ${Math.max(40, candidates * 2)}`));
      const result = await tx.execute<RankedChunk>(
        hybridSearchSql({
          queryText,
          queryVector,
          embeddingModel: deps.embedder.model,
          user,
          documentIds: options.documentIds ?? null,
          candidates,
          rrfK,
          topK,
        }),
      );
      return result.rows;
    }),
  );

  return {
    chunks,
    queryLanguage,
    embeddingModel: deps.embedder.model,
    timings: { embedMs: timer.timings.embed ?? 0, searchMs: timer.timings.search ?? 0 },
    usage: { embeddingTokens: embedded.usage.tokens },
  };
}

function assertPositiveInt(values: Record<string, number>): void {
  for (const [name, value] of Object.entries(values)) {
    if (!Number.isInteger(value) || value < 1) {
      throw new RangeError(`${name} must be a positive integer (got ${value})`);
    }
  }
}
