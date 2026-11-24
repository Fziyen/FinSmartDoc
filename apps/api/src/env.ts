import { embeddingEnvSchema, llmEnvSchema, parseEnv, retrievalEnvSchema } from '@finsmartdoc/core';
import { storageEnvSchema } from '@finsmartdoc/storage';
import { z } from 'zod';
import type { AuthConfig } from './auth/config.js';
import type { RateLimits } from './server.js';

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
  /** Fastify trustProxy: 'loopback' trusts X-Forwarded-For from the local Next proxy only. */
  TRUST_PROXY: z.string().default('loopback'),
  ...storageEnvSchema.shape,
  ...embeddingEnvSchema.shape,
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
  };
}

export function toRateLimits(env: ApiEnv): RateLimits {
  return {
    global: { max: env.RATE_LIMIT_PER_MINUTE, timeWindow: 60_000 },
    login: { max: env.LOGIN_RATE_LIMIT_PER_MINUTE, timeWindow: 60_000 },
    signup: { max: env.SIGNUP_RATE_LIMIT_PER_HOUR, timeWindow: HOUR },
  };
}

const HOUR = 3_600_000;
