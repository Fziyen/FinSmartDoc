import { pino } from 'pino';
import { loadEnv } from './env.js';

const env = loadEnv();
const log = pino({
  level: env.LOG_LEVEL,
  ...(env.NODE_ENV === 'development' ? { transport: { target: 'pino-pretty' } } : {}),
});

// The pg-boss consumer for `ingest-document` is wired up in milestone 4.
log.info({ concurrency: env.WORKER_CONCURRENCY }, 'worker started');

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    log.info({ signal }, 'worker stopping');
    process.exit(0);
  });
}

// Keep the process alive until a signal arrives.
setInterval(() => undefined, 1 << 30);
