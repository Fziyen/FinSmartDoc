import { userContextFor, type UserContext } from '@finsmartdoc/core';
import type { FastifyRequest } from 'fastify';

/**
 * Development stand-in for authentication (replaced in phase 4).
 * Reads `x-user-id`, falling back to DEV_USER_ID. Everything downstream only
 * sees a UserContext, so swapping this function is the whole auth migration.
 */
export function resolveUserContext(request: FastifyRequest, devUserId: string): UserContext {
  const header = request.headers['x-user-id'];
  const userId = typeof header === 'string' && header.trim() ? header.trim() : devUserId;
  return userContextFor(userId);
}
