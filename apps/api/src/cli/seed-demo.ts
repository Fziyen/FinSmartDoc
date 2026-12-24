/**
 * Loads the shared sample library for the demo: a handful of the invented eval-corpus
 * documents (src/demo/samples.ts), owned by `system:demo` and readable by every account.
 * Idempotent: files already in the library are skipped, failed ones are queued again.
 * The worker ingests them like any upload; with INGEST_MODE=inline (Vercel, which has no
 * worker) this script ingests them itself, so run it with the deployment's embedding
 * settings. There the daily cron also loads missing samples, so running it is optional.
 *
 *   pnpm demo:seed
 */
import {
  createEmbeddingProvider,
  toChunkingOptions,
  toEmbeddingConfig,
  type JobLogger,
} from '@finsmartdoc/core';
import { createDb } from '@finsmartdoc/db';
import { createStorage, toStorageConfig } from '@finsmartdoc/storage';
import { loadSampleLibrary } from '../demo/samples.js';
import { loadEnv } from '../env.js';
import { createInlineIngestQueue, createPgBossIngestQueue } from '../queue.js';

const consoleLog: JobLogger = {
  info: (obj, msg) => {
    console.log(msg ?? '', obj);
  },
  warn: (obj, msg) => {
    console.warn(msg ?? '', obj);
  },
  error: (obj, msg) => {
    console.error(msg ?? '', obj);
  },
  child: () => consoleLog,
};

const env = loadEnv();
const handle = createDb({ connectionString: env.DATABASE_URL });
const storage = createStorage(toStorageConfig(env));
await storage.ensureBucket();
const onError = (err: Error) => {
  console.error('pg-boss error', err);
};
const background: Promise<unknown>[] = [];
const inlineQueue =
  env.INGEST_MODE === 'inline'
    ? await createInlineIngestQueue({
        connectionString: env.DATABASE_URL,
        onError,
        deps: { db: handle.db, storage, embedder: createEmbeddingProvider(toEmbeddingConfig(env)) },
        options: { chunking: toChunkingOptions(env), contextHeader: env.CHUNK_CONTEXT_HEADER },
        log: consoleLog,
        runInBackground: (work) => {
          background.push(work);
        },
      })
    : null;
const queue = inlineQueue ?? (await createPgBossIngestQueue(env.DATABASE_URL, onError));

try {
  const queued = await loadSampleLibrary({
    db: handle.db,
    storage,
    enqueue: (job) => queue.enqueueIngest(job),
  });
  for (const file of queued) console.log(`• ${file} queued`);
  if (inlineQueue) {
    // Each enqueue started one job; finish those, then anything an earlier run left.
    await Promise.all(background);
    await inlineQueue.drain(Number.POSITIVE_INFINITY);
    console.log(`\n✓ ${String(queued.length)} sample document(s) added and indexed.`);
  } else {
    console.log(`\n✓ ${String(queued.length)} sample document(s) queued; the worker indexes them.`);
  }
} finally {
  await queue.stop();
  await handle.close();
}
