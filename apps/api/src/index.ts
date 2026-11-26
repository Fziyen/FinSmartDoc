import { writeSync } from 'node:fs';
// Vercel picks the first of app, index, server, src/app, src/index, src/server whose
// source imports from 'fastify'. This file must, or it would pick src/server.ts.
import Fastify, { type FastifyInstance } from 'fastify';

/**
 * Vercel entry point (ADR 0012). Vercel's Fastify support runs this file as one
 * function; uploads are processed inline after each response, and the daily cron in
 * vercel.json calls /internal/cron. Docker and local development start src/main.ts
 * instead.
 *
 * Everything else is loaded with a dynamic import, so a module or configuration that
 * fails at startup is caught here instead of killing the function silently. The error
 * goes to stderr (written synchronously, so it is not lost if the function stops) and
 * every request gets a 503 that says what failed, with URLs removed.
 */
function startupLog(message: string): void {
  writeSync(2, `[finsmartdoc] ${message}\n`);
}

function startupFailure(err: unknown): FastifyInstance {
  const message = (err instanceof Error ? err.message : String(err)).replace(
    /[a-z][a-z0-9+.-]*:\/\/\S+/gi,
    '<url>',
  );
  const fallback = Fastify();
  fallback.all('*', (_request, reply) =>
    reply.code(503).send({ error: { code: 'startup_failed', message } }),
  );
  return fallback;
}

startupLog('starting');
let app: FastifyInstance;
try {
  const { createVercelApp } = await import('./vercel-app.js');
  app = await createVercelApp();
  startupLog('ready');
} catch (err) {
  startupLog(`failed to start: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  app = startupFailure(err);
}
// Vercel captures listen() and routes requests to the app; the port is not used there.
await app.listen({ port: Number(process.env.API_PORT ?? 4000) });
