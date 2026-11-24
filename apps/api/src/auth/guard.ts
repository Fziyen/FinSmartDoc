import cookie from '@fastify/cookie';
import { userContextFor, type UserContext } from '@finsmartdoc/core';
import type { Db } from '@finsmartdoc/db';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { SAMPLES_PRINCIPAL } from '../demo/config.js';
import type { Actor } from '../demo/quota.js';
import { AppError } from '../errors.js';
import { sessionCookieName, type AuthConfig } from './config.js';
import { validateSession, type ActiveSession, type ClientInfo } from './sessions.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by the auth guard; null only on public routes without a valid session. */
    auth: ActiveSession | null;
  }
  interface FastifyContextConfig {
    /** Route is reachable without a session (still subject to the Origin check). */
    public?: boolean;
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export const unauthorized = () => new AppError(401, 'unauthorized', 'Sign in to continue.');

export function clientInfo(request: FastifyRequest): ClientInfo {
  const ua = request.headers['user-agent'];
  return { ip: request.ip, userAgent: typeof ua === 'string' ? ua : null };
}

/** The signed-in user's access context. Routes call this; it cannot return a guest. */
export function requireUser(request: FastifyRequest): UserContext {
  if (!request.auth) throw unauthorized();
  // Everyone can read the shared demo samples, through the same SQL access rule.
  return userContextFor(request.auth.user.id, [SAMPLES_PRINCIPAL]);
}

export function readSessionToken(request: FastifyRequest, config: AuthConfig): string | null {
  const value = request.cookies[sessionCookieName(config)];
  return typeof value === 'string' && value ? value : null;
}

export function setSessionCookie(
  reply: FastifyReply,
  config: AuthConfig,
  token: string,
  expiresAt: Date,
): void {
  reply.setCookie(sessionCookieName(config), token, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'strict',
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(reply: FastifyReply, config: AuthConfig): void {
  reply.clearCookie(sessionCookieName(config), {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'strict',
    path: '/',
  });
}

/**
 * Installs cookie parsing and one onRequest hook on the root instance, so it runs
 * for every route registered afterwards, before any body is read:
 *  1. CSRF: state-changing requests must carry an allowed Origin header.
 *  2. Authentication: non-public routes need a valid session, else 401.
 * Routes are protected by default; opting out takes `config: { public: true }`.
 */
export async function installAuthGuard(
  app: FastifyInstance,
  deps: { db: Db; config: AuthConfig; now: () => Date },
): Promise<void> {
  await app.register(cookie);
  app.decorateRequest('auth', null);
  const allowed = new Set(deps.config.allowedOrigins);

  app.addHook('onRequest', async (request) => {
    if (!SAFE_METHODS.has(request.method)) {
      const origin = request.headers.origin;
      if (typeof origin !== 'string' || !allowed.has(origin)) {
        throw new AppError(403, 'origin_rejected', 'Request origin is not allowed.');
      }
    }

    const token = readSessionToken(request, deps.config);
    request.auth = token ? await validateSession(deps, token) : null;
    if (!request.auth && request.routeOptions.config.public !== true) throw unauthorized();
  });
}

/** Who is acting, for quotas: account, its tier and client IP. */
export function actorOf(request: FastifyRequest): Actor {
  if (!request.auth) throw unauthorized();
  return { id: request.auth.user.id, kind: request.auth.user.kind, ip: request.ip };
}
