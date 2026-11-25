import {
  chunkEmbeddings,
  chunks,
  documentUnits,
  documents,
  ingestionRuns,
  eq,
  type Db,
} from '@finsmartdoc/db';

import { chunkDocument, type ChunkingOptions } from '../chunking/chunker.js';
import { embeddingInput } from '../chunking/embedding-input.js';
import { EmbeddingError, batches, type EmbeddingProvider } from '../embedding/provider.js';
import { parseDocument } from '../parsing/index.js';
import { DocumentParseError } from '../parsing/types.js';
import { StageTimer, type Clock } from '../timing.js';

/** Minimal read access to object storage; @finsmartdoc/storage satisfies it. */
export interface BlobReader {
  get(key: string): Promise<Uint8Array>;
}

export interface IngestDeps {
  db: Db;
  storage: BlobReader;
  embedder: EmbeddingProvider;
  clock?: Clock;
}

export interface IngestOptions {
  chunking: ChunkingOptions;
  /** Prefix embedding input with document title and location (CHUNK_CONTEXT_HEADER). */
  contextHeader: boolean;
}

export type IngestOutcome =
  | { status: 'succeeded'; runId: string; unitCount: number; chunkCount: number }
  /** Permanent failure (e.g. unparseable file); retrying will not help. */
  | { status: 'failed'; runId: string; error: string };

export class DocumentNotFoundError extends Error {
  constructor(readonly documentId: string) {
    super(`Document not found: ${documentId}`);
    this.name = 'DocumentNotFoundError';
  }
}

type Stage = 'parse' | 'chunk' | 'embed';

const INSERT_BATCH = 500;

/**
 * Ingests one document: load → parse → chunk → embed → store, with per-stage
 * timings in ingestion_runs (design rule 6).
 *
 * Idempotent: everything derived from the document is replaced in one
 * transaction, so a retried job never leaves duplicates.
 *
 * Errors:
 *  - unparseable input → document `failed`, returns { status: 'failed' } (no retry)
 *  - anything else (storage, embedding API, DB) → document `failed`, error is
 *    re-thrown so the queue can retry; a later attempt sets it back to `processing`
 */
export async function ingestDocument(
  deps: IngestDeps,
  documentId: string,
  options: IngestOptions,
): Promise<IngestOutcome> {
  const { db } = deps;
  const [doc] = await db.select().from(documents).where(eq(documents.id, documentId));
  if (!doc) throw new DocumentNotFoundError(documentId);

  const timer = new StageTimer<Stage>(deps.clock);
  await db
    .update(documents)
    .set({ status: 'processing', error: null })
    .where(eq(documents.id, documentId));
  const [run] = await db
    .insert(ingestionRuns)
    .values({ documentId, embeddingModel: deps.embedder.model })
    .returning({ id: ingestionRuns.id });
  if (!run) throw new Error('could not create ingestion run');

  let embeddingTokens = 0;
  let unitCount: number | null = null;
  let chunkCount: number | null = null;
  const finishRun = async (status: 'succeeded' | 'failed', error: string | null) => {
    const t = timer.timings;
    await db
      .update(ingestionRuns)
      .set({
        status,
        error,
        parseMs: t.parse ?? null,
        chunkMs: t.chunk ?? null,
        embedMs: t.embed ?? null,
        totalMs: timer.totalMs(),
        unitCount,
        chunkCount,
        embeddingTokens,
        finishedAt: new Date(),
      })
      .where(eq(ingestionRuns.id, run.id));
  };

  try {
    const bytes = await deps.storage.get(doc.storageKey);
    const parsed = await timer.time('parse', () => parseDocument(bytes, doc.mimeType));
    const { chunks: drafts, documentLanguage } = await timer.time('chunk', () =>
      chunkDocument(parsed.units, options.chunking),
    );
    unitCount = parsed.units.length;
    chunkCount = drafts.length;

    const embedded = await timer.time('embed', () =>
      deps.embedder.embedDocuments(
        drafts.map((c) => embeddingInput(c, doc.title, options.contextHeader)),
      ),
    );
    embeddingTokens = embedded.usage.tokens;
    if (embedded.vectors.length !== drafts.length) {
      throw new EmbeddingError('embedding count does not match chunk count', false);
    }

    await db.transaction(async (tx) => {
      // Cascades to chunks and chunk_embeddings.
      await tx.delete(documentUnits).where(eq(documentUnits.documentId, documentId));

      const unitIdByOrdinal = new Map<number, string>();
      for (const batch of batches(parsed.units, INSERT_BATCH)) {
        const rows = await tx
          .insert(documentUnits)
          .values(
            batch.map((u) => ({
              documentId,
              kind: u.kind,
              ordinal: u.ordinal,
              pageNumber: u.kind === 'page' ? u.pageNumber : null,
              headingPath: u.kind === 'section' ? u.headingPath : null,
              text: u.text,
              paragraphOffsets:
                u.kind === 'section'
                  ? u.paragraphOffsets
                  : u.kind === 'sheet'
                    ? u.rowOffsets
                    : null,
              sheetName: u.kind === 'sheet' ? u.sheetName : null,
              sheetColumns: u.kind === 'sheet' ? u.columns : null,
              rowNumbers: u.kind === 'sheet' ? u.rowNumbers : null,
              sheetCells: u.kind === 'sheet' ? u.rows : null,
            })),
          )
          .returning({ id: documentUnits.id, ordinal: documentUnits.ordinal });
        for (const r of rows) unitIdByOrdinal.set(r.ordinal, r.id);
      }

      for (const [batchIndex, batch] of batches(drafts, INSERT_BATCH).entries()) {
        const rows = await tx
          .insert(chunks)
          .values(
            batch.map((c) => {
              const unitId = unitIdByOrdinal.get(c.unitOrdinal);
              if (!unitId) throw new Error(`no unit for ordinal ${c.unitOrdinal}`);
              return {
                documentId,
                unitId,
                chunkIndex: c.chunkIndex,
                pageNumber: c.pageNumber,
                sectionHeading: c.sectionHeading,
                paragraphStart: c.paragraphStart,
                paragraphEnd: c.paragraphEnd,
                sheetName: c.sheetName,
                rowStart: c.rowStart,
                rowEnd: c.rowEnd,
                charStart: c.charStart,
                charEnd: c.charEnd,
                language: c.language,
                tsConfig: c.tsConfig,
                content: c.content,
                tokenEstimate: c.tokenEstimate,
              };
            }),
          )
          .returning({ id: chunks.id, chunkIndex: chunks.chunkIndex });

        await tx.insert(chunkEmbeddings).values(
          rows.map((r) => {
            const vector = embedded.vectors[r.chunkIndex];
            if (!vector)
              throw new Error(`no embedding for chunk ${r.chunkIndex} (batch ${batchIndex})`);
            return { chunkId: r.id, model: deps.embedder.model, embedding: vector };
          }),
        );
      }

      await tx
        .update(documents)
        .set({
          status: 'ready',
          error: null,
          language: documentLanguage,
          pageCount: parsed.pageCount ?? null,
          processedAt: new Date(),
        })
        .where(eq(documents.id, documentId));
    });

    await finishRun('succeeded', null);
    return { status: 'succeeded', runId: run.id, unitCount, chunkCount };
  } catch (err) {
    const message = describeError(err);
    await db
      .update(documents)
      .set({ status: 'failed', error: message })
      .where(eq(documents.id, documentId));
    await finishRun('failed', message);
    if (err instanceof DocumentParseError) {
      return { status: 'failed', runId: run.id, error: message };
    }
    if (err instanceof EmbeddingError && !err.retryable) {
      return { status: 'failed', runId: run.id, error: message };
    }
    throw err;
  }
}

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
