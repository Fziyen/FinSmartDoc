import { writeSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
// Vercel picks the first of app, index, server, src/app, src/index, src/server whose
// source imports from 'fastify'. This file must, or it would pick src/server.ts.
import type { FastifyInstance } from 'fastify';

/**
 * Vercel entry point (ADR 0012). Vercel's Fastify support runs this file as one
 * function; uploads are processed inline after each response, and the daily cron in
 * vercel.json calls /internal/cron. Docker and local development start src/main.ts
 * instead.
 *
 * Vercel captures the listen() call made while this module loads and gives up after
 * about 60 seconds if it never sees one. So the server listens right away, with no
 * top-level await, and hands each request to the Fastify app once it is built.
 *
 * The app is loaded with a dynamic import, so a module or configuration that fails at
 * startup is caught: the error goes to stderr (written synchronously) and every
 * request gets a 503 that says what failed, with URLs removed.
 */
function startupLog(message: string): void {
  writeSync(2, `[finsmartdoc] ${message}\n`);
}

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

async function load(): Promise<Handler> {
  try {
    const { createVercelApp } = await import('./vercel-app.js');
    const app: FastifyInstance = await createVercelApp();
    await app.ready();
    startupLog('ready');
    return (req, res) => {
      app.routing(req, res);
    };
  } catch (err) {
    startupLog(
      `failed to start: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`,
    );
    const message = (err instanceof Error ? err.message : String(err)).replace(
      /[a-z][a-z0-9+.-]*:\/\/\S+/gi,
      '<url>',
    );
    const body = JSON.stringify({ error: { code: 'startup_failed', message } });
    return (_req, res) => {
      res.writeHead(503, { 'content-type': 'application/json; charset=utf-8' }).end(body);
    };
  }
}

startupLog('starting');
const handler = load();
createServer((req, res) => {
  void handler.then((handle) => {
    handle(req, res);
  });
}).listen(Number(process.env.API_PORT ?? 4000), () => {
  startupLog('listening');
});
