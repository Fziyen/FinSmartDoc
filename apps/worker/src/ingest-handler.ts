import {
  DocumentNotFoundError,
  ingestDocument,
  type IngestDeps,
  type IngestDocumentJob,
  type IngestOptions,
} from '@finsmartdoc/core';
import type { Logger } from 'pino';

interface JobLike {
  id: string;
  data: IngestDocumentJob;
}

/**
 * Processes one ingest job. Resolving marks the job complete; throwing lets
 * pg-boss retry it (with backoff, per INGEST_QUEUE_OPTIONS).
 */
export function createIngestHandler(ctx: {
  deps: IngestDeps;
  options: IngestOptions;
  log: Logger;
}): (job: JobLike) => Promise<void> {
  return async (job) => {
    const log = ctx.log.child({ jobId: job.id, documentId: job.data.documentId });
    try {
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
