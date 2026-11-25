import { attachDatabasePool, waitUntil } from '@vercel/functions';
// Vercel picks the first of app, index, server, src/app, src/index, src/server whose
// source imports from 'fastify'. Without this import it would pick src/server.ts,
// which only builds the app and never listens.
import type { FastifyInstance } from 'fastify';
import { createApi } from './bootstrap.js';
import { loadEnv } from './env.js';

/**
 * Vercel entry point (ADR 0012). Vercel's Fastify support runs this file as one
 * function; uploads are processed inline after each response, and the daily cron in
 * vercel.json calls /internal/cron. Docker and local development start src/main.ts
 * instead.
 */
const env = loadEnv();
const { app }: { app: FastifyInstance } = await createApi(env, {
  runInBackground: (work) => {
    waitUntil(work);
  },
  onPool: (pool) => {
    attachDatabasePool(pool);
  },
});

await app.listen({ port: env.API_PORT });
