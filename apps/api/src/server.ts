import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';

export interface ServerOptions {
  logger?: FastifyServerOptions['logger'];
}

/** Builds the app without listening, so tests can use `app.inject()`. */
export function buildServer(options: ServerOptions = {}): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false });

  app.get('/health', () => ({ status: 'ok' }));

  return app;
}
