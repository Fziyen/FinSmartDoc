import {
  createEmbeddingProvider,
  createLlmProvider,
  toEmbeddingConfig,
  toLlmConfig,
} from '@finsmartdoc/core';
import { EMBEDDING_DIMENSIONS, createDb } from '@finsmartdoc/db';
import { createStorage, toStorageConfig } from '@finsmartdoc/storage';
import { loadEnv } from './env.js';
import { createPgBossIngestQueue } from './queue.js';
import { buildServer } from './server.js';

const env = loadEnv();
if (env.EMBEDDING_DIMENSIONS !== EMBEDDING_DIMENSIONS) {
  throw new Error(
    `EMBEDDING_DIMENSIONS=${env.EMBEDDING_DIMENSIONS} does not match the database column vector(${EMBEDDING_DIMENSIONS})`,
  );
}

const dbHandle = createDb({ connectionString: env.DATABASE_URL });
const storage = createStorage(toStorageConfig(env));
const embedder = createEmbeddingProvider(toEmbeddingConfig(env));
const llm = createLlmProvider(toLlmConfig(env));

const app = await buildServer(
  {
    db: dbHandle.db,
    storage,
    // Assigned below once pg-boss has started; the server is not listening yet.
    queue: { enqueueIngest: (job) => queue.enqueueIngest(job) },
    embedder,
    llm,
    config: {
      maxUploadBytes: env.MAX_UPLOAD_BYTES,
      devUserId: env.DEV_USER_ID,
      retrieval: {
        topK: env.RETRIEVAL_TOP_K,
        candidates: env.RETRIEVAL_CANDIDATES,
        rrfK: env.RETRIEVAL_RRF_K,
      },
    },
  },
  {
    logger:
      env.NODE_ENV === 'development'
        ? { level: env.LOG_LEVEL, transport: { target: 'pino-pretty' } }
        : { level: env.LOG_LEVEL },
  },
);

const queue = await createPgBossIngestQueue(env.DATABASE_URL, (err) => {
  app.log.error({ err }, 'pg-boss error');
});

try {
  await app.listen({ host: env.API_HOST, port: env.API_PORT });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    if (stopping) return;
    stopping = true;
    void app
      .close()
      .then(() => queue.stop())
      .then(() => dbHandle.close())
      .then(() => process.exit(0));
  });
}
