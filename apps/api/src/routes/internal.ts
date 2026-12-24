import { timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { loadSampleLibrary } from '../demo/samples.js';
import { AppError } from '../errors.js';
import { runMaintenance } from '../maintenance.js';
import type { ServerDeps } from '../server.js';

/** Jobs a single cron run processes at most, to stay inside the function time limit. */
const CRON_DRAIN_MAX = 5;

/**
 * The daily maintenance job for serverless deployments (Vercel Cron calls it with
 * `Authorization: Bearer $CRON_SECRET`). Without a secret configured the route does
 * not exist: the Docker deployment runs the same work on a timer.
 *
 * With guest accounts on, it also loads any missing sample documents, using the keys the
 * deployment already has. They are indexed one at a time, to go easy on the embedding
 * provider's rate limits. If that fails, the rest of the maintenance has already run.
 */
export const internalRoutes: FastifyPluginAsyncZod<{ deps: ServerDeps }> = (app, { deps }) => {
  const secret = deps.config.cronSecret;
  if (!secret) return Promise.resolve();
  const expected = Buffer.from(`Bearer ${secret}`);

  app.get(
    '/internal/cron',
    { config: { public: true, rateLimit: { max: 10, timeWindow: 60_000 } } },
    async (request) => {
      const given = Buffer.from(request.headers.authorization ?? '');
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
        throw new AppError(401, 'unauthorized', 'Not authorized');
      }
      const report = await runMaintenance({
        db: deps.db,
        storage: deps.storage,
        now: deps.now,
        sessionIdleMs: deps.config.auth.sessionIdleMs,
      });
      const processed = deps.queue.maintain ? await deps.queue.maintain(CRON_DRAIN_MAX) : 0;
      request.log.info({ ...report, processed }, 'maintenance finished');

      let samples = 0;
      if (deps.config.demo.guest.enabled) {
        const queued = await loadSampleLibrary({
          db: deps.db,
          storage: deps.storage,
          enqueue: (job) => deps.queue.enqueueIngest(job, { processNow: false }),
        });
        samples = queued.length;
        if (samples > 0) {
          await deps.queue.maintain?.(samples);
          request.log.info({ files: queued }, 'sample documents processed');
        }
      }
      return { ...report, processed, samples };
    },
  );
  return Promise.resolve();
};
