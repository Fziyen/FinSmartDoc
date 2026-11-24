import { sql } from '@finsmartdoc/db';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { ServerDeps } from '../server.js';

const HealthResponse = z.object({
  status: z.enum(['ok', 'degraded']),
  checks: z.object({ database: z.boolean(), storage: z.boolean() }),
});

export const healthRoutes: FastifyPluginAsyncZod<{ deps: ServerDeps }> = (app, { deps }) => {
  app.get(
    '/health',
    {
      config: { public: true },
      schema: { response: { 200: HealthResponse, 503: HealthResponse } },
    },
    async (_request, reply) => {
      const [database, storage] = await Promise.all([
        deps.db.execute(sql`select 1`).then(
          () => true,
          () => false,
        ),
        deps.storage.ping().then(
          () => true,
          () => false,
        ),
      ]);
      const ok = database && storage;
      return reply
        .status(ok ? 200 : 503)
        .send({ status: ok ? 'ok' : 'degraded', checks: { database, storage } });
    },
  );
  return Promise.resolve();
};
