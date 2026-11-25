import {
  createEmbeddingProvider,
  createLlmProvider,
  toEmbeddingConfig,
  toLlmConfig,
} from '@finsmartdoc/core';
import { EMBEDDING_DIMENSIONS, createDb } from '@finsmartdoc/db';
import { createStorage, toStorageConfig } from '@finsmartdoc/storage';
import { pruneExpiredSessions } from './auth/sessions.js';
import { pruneExpiredGuests, pruneOldEvents } from './demo/guests.js';
import { loadEnv, productionProblems, toAuthConfig, toDemoLimits, toRateLimits } from './env.js';
import { createPgBossIngestQueue } from './queue.js';
import { buildServer } from './server.js';

const env = loadEnv();
if (env.NODE_ENV === 'production') {
  const problems = productionProblems(env);
  if (problems.length) {
    throw new Error(
      `Refusing to start in production:\n${problems.map((p) => `  - ${p}`).join('\n')}`,
    );
  }
}
if (env.EMBEDDING_DIMENSIONS !== EMBEDDING_DIMENSIONS) {
  throw new Error(
    `EMBEDDING_DIMENSIONS=${env.EMBEDDING_DIMENSIONS} does not match the database column vector(${EMBEDDING_DIMENSIONS})`,
  );
}

const dbHandle = createDb({ connectionString: env.DATABASE_URL });
const storage = createStorage(toStorageConfig(env));
const embedder = createEmbeddingProvider(toEmbeddingConfig(env));
// The server calls only the metered cloud model (Anthropic, when an API key is set).
// Local models run on each user's own computer and are called from their browser.
// LLM_PROVIDER=fake gives an offline fake cloud model (tests, demos without a key).
const offline = env.LLM_PROVIDER === 'fake';
const cloudLlm = offline
  ? createLlmProvider({ provider: 'fake' })
  : env.ANTHROPIC_API_KEY
    ? createLlmProvider(toLlmConfig({ ...env, LLM_PROVIDER: 'anthropic' }))
    : null;

const authConfig = toAuthConfig(env);
const app = await buildServer(
  {
    db: dbHandle.db,
    storage,
    // Assigned below once pg-boss has started; the server is not listening yet.
    queue: { enqueueIngest: (job) => queue.enqueueIngest(job) },
    embedder,
    cloudLlm,
    now: () => new Date(),
    config: {
      maxUploadBytes: env.MAX_UPLOAD_BYTES,
      auth: authConfig,
      rateLimits: toRateLimits(env),
      demo: toDemoLimits(env),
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
  pruneExpiredGuests({ db: dbHandle.db, storage, now: () => new Date() }).then(
    (r) => {
      if (r.guests || r.storageErrors) app.log.info(r, 'pruned expired guests');
    },
    (err: unknown) => {
      app.log.error({ err }, 'guest pruning failed');
    },
  );
  // Sign-in and usage records hold IP addresses: keep them only as long as needed.
  pruneOldEvents(dbHandle.db, new Date()).then(
    (r) => {
      if (r.authEvents || r.usageEvents) app.log.info(r, 'pruned old events');
    },
    (err: unknown) => {
      app.log.error({ err }, 'event pruning failed');
    },
  );
}, 15 * 60_000);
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
