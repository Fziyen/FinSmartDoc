import { createApi } from './bootstrap.js';
import { loadEnv, toAuthConfig } from './env.js';
import { runMaintenance } from './maintenance.js';

/** Long-running server: local development and the Docker deployment. */
const env = loadEnv();
const api = await createApi(env);
const { app } = api;

try {
  await app.listen({ host: env.API_HOST, port: env.API_PORT });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

// Expired sessions are already rejected on use; pruning keeps the tables small and
// deletes expired guests and old sign-in and usage records (they hold IP addresses).
const sessionIdleMs = toAuthConfig(env).sessionIdleMs;
const pruneTimer = setInterval(() => {
  runMaintenance({
    db: api.db.db,
    storage: api.storage,
    now: () => new Date(),
    sessionIdleMs,
  }).then(
    (report) => {
      if (Object.values(report).some(Boolean)) app.log.info(report, 'maintenance finished');
    },
    (err: unknown) => {
      app.log.error({ err }, 'maintenance failed');
    },
  );
}, 15 * 60_000);
pruneTimer.unref();

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    if (stopping) return;
    stopping = true;
    clearInterval(pruneTimer);
    void api.close().then(() => process.exit(0));
  });
}
