import multipart from '@fastify/multipart';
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
import { AppError } from './errors.js';
import type { IngestQueue } from './queue.js';
import { documentRoutes } from './routes/documents.js';
import { healthRoutes } from './routes/health.js';
import { queryRoutes } from './routes/query.js';

export interface ServerDeps {
  db: Db;
  storage: ObjectStorage;
  queue: IngestQueue;
  embedder: EmbeddingProvider;
  llm: LlmProvider;
  config: {
    maxUploadBytes: number;
    devUserId: string;
    retrieval: { topK: number; candidates: number; rrfK: number };
  };
}

export interface ServerOptions {
  logger?: FastifyServerOptions['logger'];
}

/** Builds the app without listening, so tests can use `app.inject()`. */
export async function buildServer(
  deps: ServerDeps,
  options: ServerOptions = {},
): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? false }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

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
  await app.register(documentRoutes, { deps });
  await app.register(queryRoutes, { deps });

  return app;
}
