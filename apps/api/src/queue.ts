import {
  INGEST_DOCUMENT_QUEUE,
  INGEST_QUEUE_OPTIONS,
  type IngestDocumentJob,
} from '@finsmartdoc/core';
import { PgBoss } from 'pg-boss';

/** What the API needs from the job queue. Tests pass an in-memory fake. */
export interface IngestQueue {
  enqueueIngest(job: IngestDocumentJob): Promise<void>;
}

export interface PgBossIngestQueue extends IngestQueue {
  stop(): Promise<void>;
}

export async function createPgBossIngestQueue(
  connectionString: string,
  onError: (err: Error) => void,
): Promise<PgBossIngestQueue> {
  const boss = new PgBoss({ connectionString, application_name: 'finsmartdoc-api' });
  boss.on('error', onError);
  // Producer only: no maintenance or scheduling in the API process.
  await boss.start();
  await boss.createQueue(INGEST_DOCUMENT_QUEUE, INGEST_QUEUE_OPTIONS);
  return {
    async enqueueIngest(job) {
      // singletonKey: a second upload of the same document id never queues twice.
      const id = await boss.send(INGEST_DOCUMENT_QUEUE, job, { singletonKey: job.documentId });
      if (id === null) throw new Error(`ingest job for ${job.documentId} was not queued`);
    },
    stop: () => boss.stop({ graceful: true, timeout: 10_000 }),
  };
}
