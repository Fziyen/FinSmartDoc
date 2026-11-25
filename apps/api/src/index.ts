import { attachDatabasePool, waitUntil } from '@vercel/functions';
import { createApi } from './bootstrap.js';
import { loadEnv } from './env.js';

/**
 * Vercel entry point (ADR 0012). Vercel's Fastify support finds src/index.ts and runs
 * the app as one function; uploads are processed inline after each response, and
 * the daily cron in vercel.json calls /internal/cron. Docker and local development
 * start src/main.ts instead.
 */
const env = loadEnv();
const { app } = await createApi(env, {
  runInBackground: (work) => {
    waitUntil(work);
  },
  onPool: (pool) => {
    attachDatabasePool(pool);
  },
});

await app.listen({ port: env.API_PORT });
