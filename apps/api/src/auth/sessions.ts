import { eq, lt, or, sessions, users, type Db } from '@finsmartdoc/db';
import type { AuthConfig } from './config.js';
import { generateSessionToken, hashSessionToken, isWellFormedToken } from './tokens.js';

/** Writing last_seen_at on every request is wasteful; refresh it at most this often. */
const TOUCH_INTERVAL_MS = 60_000;

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  kind: 'member' | 'guest';
  /** Guests only: when the account is deleted. */
  expiresAt: Date | null;
}

export interface ActiveSession {
  id: string;
  user: AuthUser;
  expiresAt: Date;
  idleExpiresAt: Date;
}

interface SessionDeps {
  db: Db;
  config: AuthConfig;
  now: () => Date;
}

export interface ClientInfo {
  ip: string | null;
  userAgent: string | null;
}

/** Creates a session and returns the raw token. The caller sets it as a cookie and forgets it. */
export async function createSession(
  deps: SessionDeps,
  userId: string,
  client: ClientInfo,
  /** Earlier hard end, e.g. a guest account's expiry. */
  endsBy?: Date,
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateSessionToken();
  const now = deps.now();
  const absolute = now.getTime() + deps.config.sessionAbsoluteMs;
  const expiresAt = new Date(endsBy ? Math.min(absolute, endsBy.getTime()) : absolute);
  await deps.db.insert(sessions).values({
    tokenHash: hashSessionToken(token),
    userId,
    createdAt: now,
    lastSeenAt: now,
    expiresAt,
    ip: client.ip,
    userAgent: client.userAgent?.slice(0, 512) ?? null,
  });
  return { token, expiresAt };
}

/** Resolves a cookie token to a live session, deleting it if it has expired. */
export async function validateSession(
  deps: SessionDeps,
  token: string,
): Promise<ActiveSession | null> {
  if (!isWellFormedToken(token)) return null;
  const [row] = await deps.db
    .select({
      id: sessions.id,
      expiresAt: sessions.expiresAt,
      lastSeenAt: sessions.lastSeenAt,
      userId: users.id,
      email: users.email,
      displayName: users.displayName,
      kind: users.kind,
      userExpiresAt: users.expiresAt,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.tokenHash, hashSessionToken(token)))
    .limit(1);
  if (!row) return null;

  const now = deps.now();
  const idleExpiresAt = new Date(row.lastSeenAt.getTime() + deps.config.sessionIdleMs);
  const userExpired = row.userExpiresAt !== null && row.userExpiresAt <= now;
  if (row.expiresAt <= now || idleExpiresAt <= now || userExpired) {
    await deps.db.delete(sessions).where(eq(sessions.id, row.id));
    return null;
  }

  let lastSeen = row.lastSeenAt;
  if (now.getTime() - row.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    await deps.db.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.id, row.id));
    lastSeen = now;
  }
  return {
    id: row.id,
    user: {
      id: row.userId,
      email: row.email,
      displayName: row.displayName,
      kind: row.kind,
      expiresAt: row.userExpiresAt,
    },
    expiresAt: row.expiresAt,
    idleExpiresAt: new Date(
      Math.min(lastSeen.getTime() + deps.config.sessionIdleMs, row.expiresAt.getTime()),
    ),
  };
}

export async function revokeSession(db: Db, sessionId: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, sessionId));
}

/** Signs the user out everywhere; returns how many sessions were ended. */
export async function revokeAllSessions(db: Db, userId: string): Promise<number> {
  const rows = await db
    .delete(sessions)
    .where(eq(sessions.userId, userId))
    .returning({ id: sessions.id });
  return rows.length;
}

/** Removes sessions past their absolute or idle expiry. Run periodically. */
export async function pruneExpiredSessions(db: Db, now: Date, idleMs: number): Promise<number> {
  const idleCutoff = new Date(now.getTime() - idleMs);
  const rows = await db
    .delete(sessions)
    .where(or(lt(sessions.expiresAt, now), lt(sessions.lastSeenAt, idleCutoff)))
    .returning({ id: sessions.id });
  return rows.length;
}

/** JSON shape of a user in API responses. */
export function publicUser(user: AuthUser) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    kind: user.kind,
    expiresAt: user.expiresAt?.toISOString() ?? null,
  };
}
