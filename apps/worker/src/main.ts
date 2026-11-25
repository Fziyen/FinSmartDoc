import {
  INGEST_DOCUMENT_QUEUE,
  INGEST_QUEUE_OPTIONS,
  createEmbeddingProvider,
  toChunkingOptions,
  toEmbeddingConfig,
  validateChunkingOptions,
  type IngestDocumentJob,
} from '@finsmartdoc/core';
import { EMBEDDING_DIMENSIONS, createDb } from '@finsmartdoc/db';
import { createStorage, toStorageConfig } from '@finsmartdoc/storage';
import { PgBoss } from 'pg-boss';
import { pino } from 'pino';
import { loadEnv, productionProblems } from './env.js';
import { createIngestHandler } from './ingest-handler.js';

const env = loadEnv();
if (env.NODE_ENV === 'production') {
  const problems = productionProblems(env);
  if (problems.length) {
    throw new Error(
      `Refusing to start in production:\n${problems.map((p) => `  - ${p}`).join('\n')}`,
    );
  }
}
const log = pino({
  level: env.LOG_LEVEL,
  ...(env.NODE_ENV === 'development' ? { transport: { target: 'pino-pretty' } } : {}),
});

if (env.EMBEDDING_DIMENSIONS !== EMBEDDING_DIMENSIONS) {
  throw new Error(
    `EMBEDDING_DIMENSIONS=${env.EMBEDDING_DIMENSIONS} does not match the database column vector(${EMBEDDING_DIMENSIONS})`,
  );
}
const chunking = toChunkingOptions(env);
validateChunkingOptions(chunking);

const dbHandle = createDb({ connectionString: env.DATABASE_URL, max: env.WORKER_CONCURRENCY + 2 });
const storage = createStorage(toStorageConfig(env));
const embedder = createEmbeddingProvider(toEmbeddingConfig(env));

const boss = new PgBoss({
  connectionString: env.DATABASE_URL,
  application_name: 'finsmartdoc-worker',
});
boss.on('error', (err) => {
  log.error({ err }, 'pg-boss error');
});

await boss.start();
await boss.createQueue(INGEST_DOCUMENT_QUEUE, INGEST_QUEUE_OPTIONS);

const handle = createIngestHandler({
  deps: { db: dbHandle.db, storage, embedder },
  options: { chunking, contextHeader: env.CHUNK_CONTEXT_HEADER },
  log,
});
await boss.work<IngestDocumentJob>(
  INGEST_DOCUMENT_QUEUE,
  { localConcurrency: env.WORKER_CONCURRENCY },
  async (jobs) => {
    for (const job of jobs) await handle(job);
  },
);

log.info(
  {
    queue: INGEST_DOCUMENT_QUEUE,
    concurrency: env.WORKER_CONCURRENCY,
    embeddingModel: embedder.model,
  },
  'worker started',
);

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    if (stopping) return;
    stopping = true;
    log.info({ signal }, 'worker stopping');
    void boss
      .stop({ graceful: true, timeout: 30_000 })
      .then(() => dbHandle.close())
      .then(() => process.exit(0));
  });
}
