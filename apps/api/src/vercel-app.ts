import { attachDatabasePool, waitUntil } from '@vercel/functions';
import type { FastifyInstance } from 'fastify';
import { createApi } from './bootstrap.js';
import { loadEnv } from './env.js';

/** The whole API wired for Vercel; loaded by src/index.ts (ADR 0012). */
export async function createVercelApp(): Promise<FastifyInstance> {
  const env = loadEnv();
  const { app } = await createApi(env, {
    runInBackground: (work) => {
      waitUntil(work);
    },
    onPool: (pool) => {
      attachDatabasePool(pool);
    },
  });
  return app;
}
