import {
  createEmbeddingProvider,
  createLlmProvider,
  toChunkingOptions,
  toEmbeddingConfig,
  toLlmConfig,
  validateChunkingOptions,
} from '@finsmartdoc/core';
import { EMBEDDING_DIMENSIONS, createDb, type DbHandle } from '@finsmartdoc/db';
import { createStorage, toStorageConfig, type ObjectStorage } from '@finsmartdoc/storage';
import type { FastifyInstance } from 'fastify';
import {
  productionProblems,
  toAuthConfig,
  toDemoLimits,
  toRateLimits,
  type ApiEnv,
} from './env.js';
import {
  createInlineIngestQueue,
  createPgBossIngestQueue,
  type PgBossIngestQueue,
  type RunInBackground,
} from './queue.js';
import { buildServer } from './server.js';

export interface ApiRuntime {
  /** Keeps work alive after a response (waitUntil on Vercel). Inline mode needs it. */
  runInBackground?: RunInBackground;
  /** Called with the database pool once it exists (attachDatabasePool on Vercel). */
  onPool?: (pool: DbHandle['pool']) => void;
}

export interface Api {
  app: FastifyInstance;
  db: DbHandle;
  storage: ObjectStorage;
  close(): Promise<void>;
}

/**
 * Builds the whole API from validated env: database, storage, providers, queue and
 * routes. Shared by the long-running server (main.ts) and the Vercel function (index.ts).
 */
export async function createApi(env: ApiEnv, runtime: ApiRuntime = {}): Promise<Api> {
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
  const chunking = toChunkingOptions(env);
  validateChunkingOptions(chunking);

  const db = createDb({ connectionString: env.DATABASE_URL, max: env.DATABASE_POOL_MAX });
  runtime.onPool?.(db.pool);
  const storage = createStorage(toStorageConfig(env));
  const embedder = createEmbeddingProvider(toEmbeddingConfig(env));
  // The server calls only the metered cloud model (Anthropic, when an API key is set).
  // Local models run on each user's own computer and are called from their browser.
  // LLM_PROVIDER=fake gives an offline fake cloud model (tests, demos without a key).
  const cloudLlm =
    env.LLM_PROVIDER === 'fake'
      ? createLlmProvider({ provider: 'fake' })
      : env.ANTHROPIC_API_KEY
        ? createLlmProvider(toLlmConfig({ ...env, LLM_PROVIDER: 'anthropic' }))
        : null;

  const inline = env.INGEST_MODE === 'inline';
  const runInBackground = runtime.runInBackground ?? ((work: Promise<unknown>) => void work);

  // The queue needs the app's logger and the app needs the queue: the app gets a
  // forwarding queue that starts pg-boss on first use. Inline (Vercel), nothing waits
  // for it at startup, so a slow or failing queue connection never blocks /health or
  // sign-in; the worker deployment starts it before listening, as before.
  let starting: Promise<PgBossIngestQueue> | null = null;
  const getQueue = (): Promise<PgBossIngestQueue> => {
    starting ??= startQueue().catch((err: unknown) => {
      starting = null; // retry on the next use
      throw err;
    });
    return starting;
  };

  const app = await buildServer(
    {
      db: db.db,
      storage,
      queue: {
        enqueueIngest: async (job, options) => (await getQueue()).enqueueIngest(job, options),
        ...(inline
          ? {
              kick: () => {
                runInBackground(
                  getQueue().then(
                    (q) => q.kick?.(),
                    (err: unknown) => {
                      app.log.error({ err }, 'job queue failed to start');
                    },
                  ),
                );
              },
              maintain: async (max: number) => (await getQueue()).maintain?.(max) ?? 0,
            }
          : {}),
      },
      embedder,
      cloudLlm,
      now: () => new Date(),
      ...(inline ? { runInBackground } : {}),
      config: {
        maxUploadBytes: env.MAX_UPLOAD_BYTES,
        auth: toAuthConfig(env),
        rateLimits: toRateLimits(env),
        demo: toDemoLimits(env),
        retrieval: {
          topK: env.RETRIEVAL_TOP_K,
          candidates: env.RETRIEVAL_CANDIDATES,
          rrfK: env.RETRIEVAL_RRF_K,
        },
        ...(env.CRON_SECRET ? { cronSecret: env.CRON_SECRET } : {}),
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

  const onError = (err: Error) => {
    app.log.error({ err }, 'pg-boss error');
  };
  const startQueue = () =>
    inline
      ? createInlineIngestQueue({
          connectionString: env.DATABASE_URL,
          onError,
          deps: { db: db.db, storage, embedder },
          options: { chunking, contextHeader: env.CHUNK_CONTEXT_HEADER },
          log: app.log,
          runInBackground,
        })
      : createPgBossIngestQueue(env.DATABASE_URL, onError);
  if (!inline) await getQueue();
  return {
    app,
    db,
    storage,
    async close() {
      await app.close();
      if (starting) await (await starting.catch(() => null))?.stop();
      await db.close();
    },
  };
}

function parseTrustProxy(value: string): boolean | string {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}
