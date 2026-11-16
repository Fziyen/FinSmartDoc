/**
 * Job contracts shared by the API (producer) and the worker (consumer).
 * Kept free of pg-boss so core stays queue-agnostic.
 */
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
