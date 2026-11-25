import {
  chunkingEnvSchema,
  embeddingEnvSchema,
  llmEnvSchema,
  parseEnv,
  retrievalEnvSchema,
} from '@finsmartdoc/core';
import { missingStorageEnv, storageEnvSchema } from '@finsmartdoc/storage';
import { z } from 'zod';
import type { AuthConfig } from './auth/config.js';
import { deriveAuthKeys, parseMasterKey } from './auth/crypto.js';
import type { DemoLimits } from './demo/config.js';
import type { RateLimits } from './server.js';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  API_HOST: z.string().default('127.0.0.1'),
  API_PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  /** Connections per API instance. Keep it small on serverless (each instance has a pool). */
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),
  /**
   * worker: the always-on worker app processes uploads (Docker). inline: the API
   * processes them itself after responding, with no worker (Vercel, ADR 0012).
   */
  INGEST_MODE: z.enum(['worker', 'inline']).default('worker'),
  /** Bearer token Vercel Cron sends to /internal/cron. The route is off without it. */
  CRON_SECRET: z.string().min(16).optional(),
  MAX_UPLOAD_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(25 * 1024 * 1024),
  // --- authentication (ADR 0008) ---
  /** Comma-separated origins allowed to send state-changing requests (CSRF check). */
  APP_ORIGINS: z
    .string()
    .default('http://localhost:3000')
    .transform((s) =>
      s
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean),
    )
    .pipe(z.array(z.url()).min(1)),
  AUTH_COOKIE_SECURE: z.stringbool().default(true),
  /** 32 random bytes, base64. Encrypts 2FA secrets; 2FA is unavailable without it. */
  AUTH_ENCRYPTION_KEY: z.string().optional(),
  AUTH_SIGNUP_ENABLED: z.stringbool().default(true),
  SESSION_IDLE_HOURS: z.coerce
    .number()
    .positive()
    .max(24 * 30)
    .default(12),
  SESSION_ABSOLUTE_DAYS: z.coerce.number().positive().max(90).default(7),
  AUTH_LOCKOUT_THRESHOLD: z.coerce.number().int().min(3).max(100).default(5),
  AUTH_LOCKOUT_MINUTES: z.coerce
    .number()
    .positive()
    .max(24 * 60)
    .default(15),
  /** Per-IP requests per minute: everything / login attempts; sign-ups per hour. */
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
  LOGIN_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(10),
  SIGNUP_RATE_LIMIT_PER_HOUR: z.coerce.number().int().positive().default(10),
  QUERY_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(20),
  // --- demo mode: guests, sample library, cloud-model quotas (ADR 0009) ---
  GUEST_ENABLED: z.stringbool().default(true),
  GUEST_TTL_HOURS: z.coerce
    .number()
    .positive()
    .max(24 * 7)
    .default(24),
  GUEST_MAX_ACTIVE: z.coerce.number().int().positive().default(200),
  GUEST_RATE_LIMIT_PER_HOUR: z.coerce.number().int().positive().default(5),
  GUEST_CLOUD_PER_DAY: z.coerce.number().int().min(0).default(5),
  GUEST_MAX_DOCUMENTS: z.coerce.number().int().min(0).default(3),
  GUEST_MAX_UPLOAD_MB: z.coerce.number().positive().default(5),
  GUEST_UPLOADS_PER_DAY: z.coerce.number().int().min(0).default(5),
  MEMBER_CLOUD_PER_DAY: z.coerce.number().int().min(0).default(25),
  MEMBER_MAX_DOCUMENTS: z.coerce.number().int().min(0).default(50),
  MEMBER_UPLOADS_PER_DAY: z.coerce.number().int().min(0).default(30),
  CLOUD_PER_IP_PER_DAY: z.coerce.number().int().min(0).default(40),
  CLOUD_PER_USER_PER_MINUTE: z.coerce.number().int().positive().default(3),
  CLOUD_GLOBAL_PER_DAY: z.coerce.number().int().min(0).default(300),
  CLOUD_GLOBAL_TOKENS_PER_DAY: z.coerce.number().int().min(0).default(1_500_000),
  CLOUD_MAX_TOP_K: z.coerce.number().int().min(1).max(20).default(6),
  /** Fastify trustProxy: 'loopback' trusts X-Forwarded-For from the local Next proxy only. */
  TRUST_PROXY: z.string().default('loopback'),
  ...storageEnvSchema.shape,
  ...embeddingEnvSchema.shape,
  ...chunkingEnvSchema.shape,
  ...llmEnvSchema.shape,
  ...retrievalEnvSchema.shape,
});

export type ApiEnv = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): ApiEnv {
  return parseEnv(EnvSchema, source, 'API');
}

export function toAuthConfig(env: ApiEnv): AuthConfig {
  return {
    sessionIdleMs: env.SESSION_IDLE_HOURS * HOUR,
    sessionAbsoluteMs: env.SESSION_ABSOLUTE_DAYS * 24 * HOUR,
    cookieSecure: env.AUTH_COOKIE_SECURE,
    allowedOrigins: env.APP_ORIGINS.map((o) => new URL(o).origin),
    lockoutThreshold: env.AUTH_LOCKOUT_THRESHOLD,
    lockoutMs: env.AUTH_LOCKOUT_MINUTES * 60_000,
    signupEnabled: env.AUTH_SIGNUP_ENABLED,
    keys: env.AUTH_ENCRYPTION_KEY ? deriveAuthKeys(parseMasterKey(env.AUTH_ENCRYPTION_KEY)) : null,
  };
}

export function toRateLimits(env: ApiEnv): RateLimits {
  return {
    global: { max: env.RATE_LIMIT_PER_MINUTE, timeWindow: 60_000 },
    login: { max: env.LOGIN_RATE_LIMIT_PER_MINUTE, timeWindow: 60_000 },
    signup: { max: env.SIGNUP_RATE_LIMIT_PER_HOUR, timeWindow: HOUR },
    guest: { max: env.GUEST_RATE_LIMIT_PER_HOUR, timeWindow: HOUR },
    query: { max: env.QUERY_RATE_LIMIT_PER_MINUTE, timeWindow: 60_000 },
  };
}

export function toDemoLimits(env: ApiEnv): DemoLimits {
  return {
    guest: {
      enabled: env.GUEST_ENABLED,
      ttlMs: env.GUEST_TTL_HOURS * HOUR,
      maxActive: env.GUEST_MAX_ACTIVE,
      cloudPerDay: env.GUEST_CLOUD_PER_DAY,
      maxDocuments: env.GUEST_MAX_DOCUMENTS,
      maxUploadBytes: Math.min(env.GUEST_MAX_UPLOAD_MB * 1024 * 1024, env.MAX_UPLOAD_BYTES),
      uploadsPerDay: env.GUEST_UPLOADS_PER_DAY,
    },
    member: {
      cloudPerDay: env.MEMBER_CLOUD_PER_DAY,
      maxDocuments: env.MEMBER_MAX_DOCUMENTS,
      maxUploadBytes: env.MAX_UPLOAD_BYTES,
      uploadsPerDay: env.MEMBER_UPLOADS_PER_DAY,
    },
    cloud: {
      perIpPerDay: env.CLOUD_PER_IP_PER_DAY,
      perUserPerMinute: env.CLOUD_PER_USER_PER_MINUTE,
      globalPerDay: env.CLOUD_GLOBAL_PER_DAY,
      globalTokensPerDay: env.CLOUD_GLOBAL_TOKENS_PER_DAY,
      maxTopK: env.CLOUD_MAX_TOP_K,
    },
  };
}

const HOUR = 3_600_000;

/** Development placeholders from .env.example and docker-compose.yml. */
const DEV_SECRETS = new Set(['finsmartdoc', 'finsmartdoc-dev-secret']);

/**
 * Settings that are fine on a laptop but unsafe or wrong on a public server. Returns
 * one message per problem; main.ts refuses to start in production if any are found.
 */
export function productionProblems(env: ApiEnv): string[] {
  const problems: string[] = [];
  if (!env.AUTH_ENCRYPTION_KEY)
    problems.push('AUTH_ENCRYPTION_KEY is not set (openssl rand -base64 32).');
  if (!env.AUTH_COOKIE_SECURE)
    problems.push('AUTH_COOKIE_SECURE=false: session cookies would travel over plain HTTP.');
  for (const origin of env.APP_ORIGINS) {
    if (new URL(origin).protocol !== 'https:')
      problems.push(`APP_ORIGINS entry ${origin} is not HTTPS.`);
  }
  if (env.STORAGE_PROVIDER === 's3' && DEV_SECRETS.has(env.S3_SECRET_KEY ?? ''))
    problems.push('S3_SECRET_KEY is the development placeholder.');
  if (DEV_SECRETS.has(databasePassword(env.DATABASE_URL)))
    problems.push('DATABASE_URL uses the development password.');
  if (env.EMBEDDING_PROVIDER === 'fake')
    problems.push('EMBEDDING_PROVIDER=fake: search results would be meaningless.');
  if (env.INGEST_MODE === 'inline' && !env.CRON_SECRET)
    problems.push('INGEST_MODE=inline needs CRON_SECRET for the daily maintenance job.');
  for (const name of missingStorageEnv(env)) problems.push(`${name} is not set.`);
  if (env.LLM_PROVIDER === 'fake')
    problems.push('LLM_PROVIDER=fake: cloud answers would be canned extracts.');
  return problems;
}

function databasePassword(url: string): string {
  try {
    return decodeURIComponent(new URL(url).password);
  } catch {
    return '';
  }
}
