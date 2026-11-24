import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { actorOf } from '../auth/guard.js';
import { cloudQuota } from '../demo/quota.js';
import type { ServerDeps } from '../server.js';

const ModelSchema = z.object({
  tier: z.enum(['local', 'cloud']),
  name: z.string(),
  available: z.boolean(),
  /** Daily quota for this account; null for the local model (no daily limit). */
  quota: z
    .object({
      limit: z.number(),
      used: z.number(),
      remaining: z.number(),
      resetsAt: z.string(),
      blockedBy: z.string().nullable(),
    })
    .nullable(),
});

/** What the model picker shows: both tiers, and the caller's cloud quota. */
export const modelRoutes: FastifyPluginAsyncZod<{ deps: ServerDeps }> = (app, { deps }) => {
  app.get(
    '/models',
    { schema: { response: { 200: z.object({ models: z.array(ModelSchema) }) } } },
    async (request) => {
      const actor = actorOf(request);
      const quota = await cloudQuota(
        { db: deps.db, limits: deps.config.demo, now: deps.now },
        actor,
      );
      return {
        models: [
          // Runs on the user's computer (LM Studio, Ollama…), chosen in the browser.
          { tier: 'local' as const, name: 'your computer', available: true, quota: null },
          {
            tier: 'cloud' as const,
            name: deps.cloudLlm?.model ?? 'not configured',
            available: deps.cloudLlm !== null,
            quota: deps.cloudLlm ? quota : null,
          },
        ],
      };
    },
  );
  return Promise.resolve();
};
