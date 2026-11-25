import { z } from 'zod';
import type { StorageConfig } from './types.js';

export const storageEnvSchema = z.object({
  /** s3: any S3-compatible service (RustFS locally). vercel-blob: a private Blob store. */
  STORAGE_PROVIDER: z.enum(['s3', 'vercel-blob']).default('s3'),
  S3_ENDPOINT: z.url().optional(),
  S3_REGION: z.string().min(1).default('us-east-1'),
  S3_BUCKET: z.string().min(3).optional(),
  S3_ACCESS_KEY: z.string().min(1).optional(),
  S3_SECRET_KEY: z.string().min(1).optional(),
  S3_FORCE_PATH_STYLE: z
    .enum(['true', 'false', '1', '0'])
    .default('true')
    .transform((v) => v === 'true' || v === '1'),
  /** Set by Vercel when a Blob store is connected to the project. */
  BLOB_READ_WRITE_TOKEN: z.string().min(1).optional(),
});
export type StorageEnv = z.infer<typeof storageEnvSchema>;

/** Variables the chosen provider needs but the environment lacks. */
export function missingStorageEnv(env: StorageEnv): string[] {
  if (env.STORAGE_PROVIDER === 'vercel-blob') {
    return env.BLOB_READ_WRITE_TOKEN ? [] : ['BLOB_READ_WRITE_TOKEN'];
  }
  return (['S3_BUCKET', 'S3_ACCESS_KEY', 'S3_SECRET_KEY'] as const).filter((k) => !env[k]);
}

export function toStorageConfig(env: StorageEnv): StorageConfig {
  const missing = missingStorageEnv(env);
  if (missing.length) {
    throw new Error(`STORAGE_PROVIDER=${env.STORAGE_PROVIDER} needs ${missing.join(', ')}`);
  }
  if (env.STORAGE_PROVIDER === 'vercel-blob') {
    return { provider: 'vercel-blob', token: env.BLOB_READ_WRITE_TOKEN ?? '' };
  }
  return {
    provider: 's3',
    region: env.S3_REGION,
    bucket: env.S3_BUCKET ?? '',
    accessKeyId: env.S3_ACCESS_KEY ?? '',
    secretAccessKey: env.S3_SECRET_KEY ?? '',
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT } : {}),
  };
}
