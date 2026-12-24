import {
  INGEST_DOCUMENT_QUEUE,
  INGEST_QUEUE_OPTIONS,
  createIngestHandler,
  type IngestDeps,
  type IngestDocumentJob,
  type IngestOptions,
  type JobLogger,
} from '@finsmartdoc/core';
import { PgBoss } from 'pg-boss';

export interface EnqueueOptions {
  /**
   * Inline mode: false leaves the job waiting instead of processing it right away, for a
   * caller that queues several and then runs them one at a time with `maintain`.
   */
  processNow?: boolean;
}

/** What the API needs from the job queue. Tests pass an in-memory fake. */
export interface IngestQueue {
  enqueueIngest(job: IngestDocumentJob, options?: EnqueueOptions): Promise<void>;
  /**
   * Inline mode only: a hint that documents are waiting (the web app is polling
   * them). Starts processing in the background if nothing has recently.
   */
  kick?(): void;
  /** Inline mode only: maintenance, then up to `max` waiting jobs. Returns how many ran. */
  maintain?(max: number): Promise<number>;
}

export interface PgBossIngestQueue extends IngestQueue {
  stop(): Promise<void>;
}

/** Keeps background work alive after the response is sent (waitUntil on Vercel). */
export type RunInBackground = (work: Promise<unknown>) => void;

async function startBoss(connectionString: string, onError: (err: Error) => void): Promise<PgBoss> {
  const boss = new PgBoss({
    connectionString,
    application_name: 'finsmartdoc-api',
    // No timers in the API: the worker (or the cron route, inline) does maintenance.
    supervise: false,
    schedule: false,
  });
  boss.on('error', onError);
  await boss.start();
  await boss.createQueue(INGEST_DOCUMENT_QUEUE, INGEST_QUEUE_OPTIONS);
  return boss;
}

async function send(boss: PgBoss, job: IngestDocumentJob): Promise<void> {
  // singletonKey: a second upload of the same document id never queues twice.
  const id = await boss.send(INGEST_DOCUMENT_QUEUE, job, { singletonKey: job.documentId });
  if (id === null) throw new Error(`ingest job for ${job.documentId} was not queued`);
}

/** Producer only: the always-on worker processes the jobs (Docker deployment). */
export async function createPgBossIngestQueue(
  connectionString: string,
  onError: (err: Error) => void,
): Promise<PgBossIngestQueue> {
  const boss = await startBoss(connectionString, onError);
  return {
    enqueueIngest: (job) => send(boss, job),
    stop: () => boss.stop({ graceful: true, timeout: 10_000 }),
  };
}

export interface InlineIngestQueue extends PgBossIngestQueue {
  kick(): void;
  maintain(max: number): Promise<number>;
  /** Processes waiting jobs one at a time, up to `max`; returns how many ran. */
  drain(max: number): Promise<number>;
  /** pg-boss maintenance: expires stuck jobs so they are retried. */
  supervise(): Promise<void>;
}

/** Kicks closer together than this are ignored (the web app polls every few seconds). */
const KICK_INTERVAL_MS = 15_000;
/** Maintenance runs at most this often from kicks; the daily cron runs it too. */
const SUPERVISE_INTERVAL_MS = 5 * 60_000;

/**
 * The same pg-boss queue with no worker process (serverless deployment). The API
 * processes a job itself after responding to the upload; failed jobs come back
 * through pg-boss's retry and backoff and are picked up by the next kick or the
 * cron route. pg-boss locks each fetched job, so concurrent drains never run the
 * same job twice.
 */
export async function createInlineIngestQueue(ctx: {
  connectionString: string;
  onError: (err: Error) => void;
  deps: IngestDeps;
  options: IngestOptions;
  log: JobLogger;
  runInBackground: RunInBackground;
  now?: () => number;
}): Promise<InlineIngestQueue> {
  const boss = await startBoss(ctx.connectionString, ctx.onError);
  const handle = createIngestHandler({ deps: ctx.deps, options: ctx.options, log: ctx.log });
  const now = ctx.now ?? Date.now;
  let lastKick = -Infinity;
  let lastSupervise = -Infinity;

  async function drain(max: number): Promise<number> {
    let ran = 0;
    while (ran < max) {
      const [job] = await boss.fetch<IngestDocumentJob>(INGEST_DOCUMENT_QUEUE);
      if (!job) break;
      ran++;
      try {
        await handle(job);
        await boss.complete(INGEST_DOCUMENT_QUEUE, job.id);
      } catch (err) {
        await boss.fail(INGEST_DOCUMENT_QUEUE, job.id, {
          message: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return ran;
  }

  async function supervise(): Promise<void> {
    lastSupervise = now();
    await boss.supervise(INGEST_DOCUMENT_QUEUE);
  }

  function background(work: () => Promise<unknown>): void {
    ctx.runInBackground(
      work().catch((err: unknown) => {
        ctx.log.error({ err }, 'inline ingestion failed');
      }),
    );
  }

  return {
    async enqueueIngest(job, options) {
      await send(boss, job);
      if (options?.processNow === false) return;
      lastKick = now();
      background(() => drain(1));
    },
    kick() {
      const t = now();
      if (t - lastKick < KICK_INTERVAL_MS) return;
      lastKick = t;
      const maintain = t - lastSupervise >= SUPERVISE_INTERVAL_MS;
      background(async () => {
        if (maintain) await supervise();
        return drain(1);
      });
    },
    async maintain(max) {
      await supervise();
      return drain(max);
    },
    drain,
    supervise,
    stop: () => boss.stop({ graceful: true, timeout: 10_000 }),
  };
}
