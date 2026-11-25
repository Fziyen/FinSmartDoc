import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import type { EmbeddingProvider, LlmProvider } from '@finsmartdoc/core';
import type { Db } from '@finsmartdoc/db';
import type { ObjectStorage } from '@finsmartdoc/storage';
import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyServerOptions,
} from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { AuthConfig } from './auth/config.js';
import type { DemoLimits } from './demo/config.js';
import { installAuthGuard } from './auth/guard.js';
import { AppError } from './errors.js';
import type { IngestQueue, RunInBackground } from './queue.js';
import { authRoutes } from './routes/auth.js';
import { documentRoutes } from './routes/documents.js';
import { healthRoutes } from './routes/health.js';
import { internalRoutes } from './routes/internal.js';
import { modelRoutes } from './routes/models.js';
import { queryRoutes } from './routes/query.js';

export interface ServerDeps {
  db: Db;
  storage: ObjectStorage;
  queue: IngestQueue;
  embedder: EmbeddingProvider;
  /** The metered cloud model; null when no API key is configured. */
  cloudLlm: LlmProvider | null;
  /** Injected clock, so session expiry and lockout are testable. */
  now: () => Date;
  /**
   * Serverless only: keeps work running after the response is sent (waitUntil). Used
   * for cleanup that the Docker deployment does on a timer.
   */
  runInBackground?: RunInBackground;
  config: {
    maxUploadBytes: number;
    retrieval: { topK: number; candidates: number; rrfK: number };
    auth: AuthConfig;
    rateLimits: RateLimits;
    demo: DemoLimits;
    /** Enables /internal/cron (serverless maintenance). */
    cronSecret?: string;
  };
}

export interface RateLimit {
  max: number;
  timeWindow: number;
}

/** Per client IP. Account lockout (AuthConfig) covers distributed guessing on one account. */
export interface RateLimits {
  global: RateLimit;
  login: RateLimit;
  signup: RateLimit;
  /** Guest accounts created per IP. */
  guest: RateLimit;
  /** Questions per IP, any model: protects the local model and query embeddings. */
  query: RateLimit;
}

export interface ServerOptions {
  logger?: FastifyServerOptions['logger'];
  /** Which proxies to trust for X-Forwarded-For (client IP for rate limits and audit). */
  trustProxy?: FastifyServerOptions['trustProxy'];
}

/** Builds the app without listening, so tests can use `app.inject()`. */
export async function buildServer(
  deps: ServerDeps,
  options: ServerOptions = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? false,
    trustProxy: options.trustProxy ?? false,
  }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  // JSON API: nothing may be loaded or executed from its responses. frame-ancestors
  // 'self' lets the web app (same origin through its /api proxy) embed the PDF route.
  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: { defaultSrc: ["'none'"], frameAncestors: ["'self'"] },
    },
    frameguard: { action: 'sameorigin' },
    crossOriginResourcePolicy: { policy: 'same-origin' },
  });

  await app.register(rateLimit, {
    global: true,
    ...deps.config.rateLimits.global,
    errorResponseBuilder: (_request, context) =>
      new AppError(429, 'rate_limited', 'Too many requests. Try again shortly.', {
        retryAfterSeconds: Math.ceil(context.ttl / 1000),
      }),
  });

  // Responses carry private data; keep them out of browser and proxy caches.
  app.addHook('onSend', async (_request, reply) => {
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
  });

  await installAuthGuard(app, { db: deps.db, config: deps.config.auth, now: deps.now });

  await app.register(multipart, {
    limits: { fileSize: deps.config.maxUploadBytes, files: 1, fields: 5 },
  });

  app.setErrorHandler((error: FastifyError | AppError, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send({
        error: { code: error.code, message: error.message, ...error.details },
      });
    }
    if (hasZodFastifySchemaValidationErrors(error)) {
      return reply.status(400).send({
        error: { code: 'validation_error', message: 'Invalid request', issues: error.validation },
      });
    }
    const status = typeof error.statusCode === 'number' ? error.statusCode : 500;
    if (status >= 500) request.log.error({ err: error }, 'unhandled error');
    return reply.status(status).send({
      error: {
        code: status >= 500 ? 'internal_error' : error.code,
        message: status >= 500 ? 'Internal server error' : error.message,
      },
    });
  });

  await app.register(healthRoutes, { deps });
  await app.register(authRoutes, { deps });
  await app.register(documentRoutes, { deps });
  await app.register(queryRoutes, { deps });
  await app.register(modelRoutes, { deps });
  await app.register(internalRoutes, { deps });

  return app;
}
