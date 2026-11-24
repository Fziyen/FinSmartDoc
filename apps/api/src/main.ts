import {
  createEmbeddingProvider,
  createLlmProvider,
  toEmbeddingConfig,
  toLlmConfig,
} from '@finsmartdoc/core';
import { EMBEDDING_DIMENSIONS, createDb } from '@finsmartdoc/db';
import { createStorage, toStorageConfig } from '@finsmartdoc/storage';
import { pruneExpiredSessions } from './auth/sessions.js';
import { loadEnv, toAuthConfig, toRateLimits } from './env.js';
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

const authConfig = toAuthConfig(env);
const app = await buildServer(
  {
    db: dbHandle.db,
    storage,
    // Assigned below once pg-boss has started; the server is not listening yet.
    queue: { enqueueIngest: (job) => queue.enqueueIngest(job) },
    embedder,
    llm,
    now: () => new Date(),
    config: {
      maxUploadBytes: env.MAX_UPLOAD_BYTES,
      auth: authConfig,
      rateLimits: toRateLimits(env),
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
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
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

// Expired sessions are already rejected on use; this only keeps the table small.
const pruneTimer = setInterval(() => {
  pruneExpiredSessions(dbHandle.db, new Date(), authConfig.sessionIdleMs).then(
    (n) => {
      if (n) app.log.info({ removed: n }, 'pruned expired sessions');
    },
    (err: unknown) => {
      app.log.error({ err }, 'session pruning failed');
    },
  );
}, 3_600_000);
pruneTimer.unref();

function parseTrustProxy(value: string): boolean | string {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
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
