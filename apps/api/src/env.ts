import { embeddingEnvSchema, llmEnvSchema, parseEnv, retrievalEnvSchema } from '@finsmartdoc/core';
import { storageEnvSchema } from '@finsmartdoc/storage';
import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  API_HOST: z.string().default('127.0.0.1'),
  API_PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  MAX_UPLOAD_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(25 * 1024 * 1024),
  DEV_USER_ID: z.string().min(1).default('dev-user'),
  ...storageEnvSchema.shape,
  ...embeddingEnvSchema.shape,
  ...llmEnvSchema.shape,
  ...retrievalEnvSchema.shape,
});

export type ApiEnv = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): ApiEnv {
  return parseEnv(EnvSchema, source, 'API');
}
