import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  DEFAULT_CHUNKING_OPTIONS,
  ingestDocument,
  userContextFor,
  type ChunkingOptions,
  type EmbeddingProvider,
  type UserContext,
} from '@finsmartdoc/core';
import { chunks, documentUnits, documents, eq, type Db } from '@finsmartdoc/db';
import { startTestDatabase, type TestDatabase } from '@finsmartdoc/db/testing';
import { CORPUS_FILES_DIR, corpusFileName, corpusMimeType } from '../corpus/corpus.js';
import type { Question } from '../golden/schema.js';
import type { ResolvedEvidence, ValidationReport } from '../golden/validate.js';
import { gradeChunkForSpan, type Grade, type QuestionRelevance } from '../metrics/ranking.js';

export const EVAL_USER_ID = 'eval-user';

export interface IngestSettings {
  chunking: ChunkingOptions;
  /** Prefix embedding input with document title and location (CHUNK_CONTEXT_HEADER). */
  contextHeader: boolean;
}

export const DEFAULT_INGEST_SETTINGS: IngestSettings = {
  chunking: DEFAULT_CHUNKING_OPTIONS,
  contextHeader: true,
};

export interface EvalEnvironment {
  db: Db;
  user: UserContext;
  /** Corpus document id (slug) → database document id. */
  documentIds: Map<string, string>;
  chunkCount: number;
  ingestMs: number;
  stop(): Promise<void>;
}

/**
 * Starts a throwaway pgvector database (same image as docker-compose), runs the
 * migrations and ingests the whole corpus through the real ingest pipeline.
 * No dependency on the developer's database or S3.
 */
export async function startEvalEnvironment(
  report: Pick<ValidationReport, 'corpus'>,
  embedder: EmbeddingProvider,
  settings: IngestSettings = DEFAULT_INGEST_SETTINGS,
): Promise<EvalEnvironment> {
  const tdb: TestDatabase = await startTestDatabase();
  try {
    const started = performance.now();
    const documentIds = new Map<string, string>();
    for (const { doc } of report.corpus) {
      const fileName = corpusFileName(doc);
      const bytes = new Uint8Array(await readFile(`${CORPUS_FILES_DIR}${fileName}`));
      const [row] = await tdb.db
        .insert(documents)
        .values({
          ownerId: EVAL_USER_ID,
          title: doc.title,
          filename: fileName,
          mimeType: corpusMimeType(doc),
          sizeBytes: bytes.byteLength,
          sha256: createHash('sha256').update(bytes).digest('hex'),
          storageKey: fileName,
        })
        .returning({ id: documents.id });
      if (!row) throw new Error(`could not insert ${doc.id}`);
      const outcome = await ingestDocument(
        { db: tdb.db, storage: { get: () => Promise.resolve(bytes) }, embedder },
        row.id,
        settings,
      );
      if (outcome.status !== 'succeeded') {
        throw new Error(`ingesting ${doc.id} failed: ${outcome.error}`);
      }
      documentIds.set(doc.id, row.id);
    }
    const chunkCount = await tdb.db.$count(chunks);
    return {
      db: tdb.db,
      user: userContextFor(EVAL_USER_ID),
      documentIds,
      chunkCount,
      ingestMs: Math.round(performance.now() - started),
      stop: () => tdb.stop(),
    };
  } catch (err) {
    await tdb.stop();
    throw err;
  }
}

/**
 * Turns each question's gold spans into graded chunk relevance for the chunks that
 * were actually produced in this environment. Throws if a span has no relevant chunk,
 * which would make every ranking metric meaningless for that question.
 */
export async function resolveRelevance(
  env: EvalEnvironment,
  questions: readonly Question[],
  resolved: ReadonlyMap<string, readonly ResolvedEvidence[]>,
): Promise<Map<string, QuestionRelevance>> {
  const chunksByUnit = new Map<string, { id: string; charStart: number; charEnd: number }[]>();
  const loadUnitChunks = async (docId: string, ordinal: number) => {
    const key = `${docId}#${ordinal}`;
    const cached = chunksByUnit.get(key);
    if (cached) return cached;
    const rows = await env.db
      .select({
        id: chunks.id,
        charStart: chunks.charStart,
        charEnd: chunks.charEnd,
        ordinal: documentUnits.ordinal,
      })
      .from(chunks)
      .innerJoin(documentUnits, eq(documentUnits.id, chunks.unitId))
      .where(eq(chunks.documentId, docId));
    for (const r of rows) {
      const k = `${docId}#${r.ordinal}`;
      const list = chunksByUnit.get(k) ?? [];
      list.push({ id: r.id, charStart: r.charStart, charEnd: r.charEnd });
      chunksByUnit.set(k, list);
    }
    return chunksByUnit.get(key) ?? [];
  };

  const out = new Map<string, QuestionRelevance>();
  for (const q of questions) {
    if (!q.answerable) continue;
    const spans: Map<string, Grade>[] = [];
    for (const ev of resolved.get(q.id) ?? []) {
      const docId = env.documentIds.get(ev.doc);
      if (!docId) throw new Error(`${q.id}: document ${ev.doc} was not ingested`);
      const span = new Map<string, Grade>();
      for (const c of await loadUnitChunks(docId, ev.unitOrdinal)) {
        const grade = gradeChunkForSpan(c, ev);
        if (grade > 0) span.set(c.id, grade);
      }
      if (span.size === 0) throw new Error(`${q.id}: no chunk covers the evidence in ${ev.doc}`);
      spans.push(span);
    }
    out.set(q.id, { spans });
  }
  return out;
}
