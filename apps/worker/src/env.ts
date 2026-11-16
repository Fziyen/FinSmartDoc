import { chunkingEnvSchema, embeddingEnvSchema, parseEnv } from '@finsmartdoc/core';
import { storageEnvSchema } from '@finsmartdoc/storage';
import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  DATABASE_URL: z.string().min(1),
  WORKER_CONCURRENCY: z.coerce.number().int().positive().default(2),
  ...storageEnvSchema.shape,
  ...embeddingEnvSchema.shape,
  ...chunkingEnvSchema.shape,
});

export type WorkerEnv = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): WorkerEnv {
  return parseEnv(EnvSchema, source, 'worker');
}
