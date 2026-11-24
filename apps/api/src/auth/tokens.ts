import { createHash, randomBytes } from 'node:crypto';

/** 256 bits from the OS CSPRNG, base64url (43 chars). */
export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Only this hash is stored, so a database leak does not yield usable session
 * tokens. A fast hash is fine here: the input is 256 random bits, not a password.
 */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Cheap shape check before touching the database. */
export function isWellFormedToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}
