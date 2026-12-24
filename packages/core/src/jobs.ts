/**
 * Job contracts shared by the API (producer) and the worker (consumer).
 * Kept free of pg-boss so core stays queue-agnostic.
 */
import { documents, eq } from '@finsmartdoc/db';
import {
  DocumentNotFoundError,
  ingestDocument,
  type IngestDeps,
  type IngestOptions,
} from './pipeline/ingest.js';

export const INGEST_DOCUMENT_QUEUE = 'ingest-document';

export interface IngestDocumentJob {
  documentId: string;
}

/**
 * Queue settings (pg-boss QueueOptions shape, kept as plain data). Both apps
 * call createQueue with these, so whichever starts first creates the queue.
 */
export const INGEST_QUEUE_OPTIONS = {
  retryLimit: 3,
  retryDelay: 15,
  retryBackoff: true,
  /** Parsing + embedding a large document can take a while. */
  expireInSeconds: 15 * 60,
} as const;

/** The logging a job handler needs; pino's Logger fits it. */
export interface JobLogger {
  info(obj: object, msg?: string): void;
  warn(obj: object | string, msg?: string): void;
  error(obj: object, msg?: string): void;
  child(bindings: Record<string, unknown>): JobLogger;
}

interface JobLike {
  id: string;
  data: IngestDocumentJob;
}

/**
 * Processes one ingest job, for both the always-on worker and the API's inline mode.
 * Resolving marks the job complete; throwing lets pg-boss retry it (with backoff, per
 * INGEST_QUEUE_OPTIONS).
 *
 * A document that is already `ready` is left alone. A retry can outlive the problem it was
 * for (the document was queued again and succeeded); redoing it would cost embedding
 * tokens, and a failure would mark a working document failed.
 */
export function createIngestHandler(ctx: {
  deps: IngestDeps;
  options: IngestOptions;
  log: JobLogger;
}): (job: JobLike) => Promise<void> {
  return async (job) => {
    const log = ctx.log.child({ jobId: job.id, documentId: job.data.documentId });
    try {
      const [doc] = await ctx.deps.db
        .select({ status: documents.status })
        .from(documents)
        .where(eq(documents.id, job.data.documentId));
      if (doc?.status === 'ready') {
        log.info({}, 'document already processed, skipping');
        return;
      }
      const outcome = await ingestDocument(ctx.deps, job.data.documentId, ctx.options);
      if (outcome.status === 'succeeded') {
        log.info({ units: outcome.unitCount, chunks: outcome.chunkCount }, 'document ingested');
      } else {
        log.warn({ error: outcome.error }, 'document failed permanently');
      }
    } catch (err) {
      if (err instanceof DocumentNotFoundError) {
        // Deleted before the job ran; nothing to retry.
        log.warn('document no longer exists, skipping');
        return;
      }
      log.error({ err }, 'ingestion failed, will retry');
      throw err;
    }
  };
}
