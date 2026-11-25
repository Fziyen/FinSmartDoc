import { randomBytes } from 'node:crypto';
import {
  and,
  authEvents,
  count,
  documents,
  eq,
  inArray,
  lt,
  queryLogs,
  sql,
  usageEvents,
  users,
  type Db,
} from '@finsmartdoc/db';
import type { ObjectStorage } from '@finsmartdoc/storage';
import { recordAuthEvent } from '../auth/service.js';
import { createSession, type ClientInfo } from '../auth/sessions.js';
import type { AuthConfig } from '../auth/config.js';
import { AppError } from '../errors.js';
import type { DemoLimits } from './config.js';

export interface GuestDeps {
  db: Db;
  config: AuthConfig;
  limits: DemoLimits;
  now: () => Date;
}

/**
 * A temporary account without credentials: it exists only as long as its session, and
 * its documents are deleted with it. Created per click on "Try the demo".
 */
export async function createGuest(deps: GuestDeps, client: ClientInfo) {
  if (!deps.limits.guest.enabled)
    throw new AppError(403, 'guests_disabled', 'The guest demo is turned off on this server.');
  const now = deps.now();
  const [active] = await deps.db
    .select({ n: count() })
    .from(users)
    .where(and(eq(users.kind, 'guest'), sql`${users.expiresAt} > ${now}`));
  if ((active?.n ?? 0) >= deps.limits.guest.maxActive) {
    throw new AppError(
      503,
      'demo_full',
      'The demo is at capacity right now. Try again later, or create an account.',
    );
  }

  const expiresAt = new Date(now.getTime() + deps.limits.guest.ttlMs);
  const handle = randomBytes(9).toString('base64url');
  // .invalid is reserved (RFC 2606): this address can never receive mail or be signed up.
  const email = `guest-${handle}@guest.invalid`;
  const [user] = await deps.db
    .insert(users)
    .values({
      email,
      emailNormalized: email.toLowerCase(),
      displayName: 'Guest',
      kind: 'guest',
      expiresAt,
    })
    .returning({ id: users.id });
  if (!user) throw new Error('guest insert failed');
  await recordAuthEvent(deps.db, 'guest_created', client, { userId: user.id });
  const session = await createSession(deps, user.id, client, expiresAt);
  return { userId: user.id, ...session };
}

/**
 * Deletes expired guests with their documents, stored files and logged questions and
 * answers (query_logs has no foreign key, so they are removed here). Files go first; a file
 * that cannot be deleted is logged by the caller and retried on the next run, because
 * the guest row (and its documents) stay until their files are gone.
 */
export async function pruneExpiredGuests(
  deps: { db: Db; storage: ObjectStorage; now: () => Date },
  batch = 100,
): Promise<{ guests: number; documents: number; storageErrors: number }> {
  const expired = await deps.db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.kind, 'guest'), lt(users.expiresAt, deps.now())))
    .limit(batch);
  let docCount = 0;
  let storageErrors = 0;
  const removable: string[] = [];
  for (const guest of expired) {
    const docs = await deps.db
      .select({ id: documents.id, storageKey: documents.storageKey })
      .from(documents)
      .where(eq(documents.ownerId, guest.id));
    let ok = true;
    for (const doc of docs) {
      try {
        await deps.storage.delete(doc.storageKey);
        await deps.db.delete(documents).where(eq(documents.id, doc.id));
        docCount++;
      } catch {
        ok = false;
        storageErrors++;
      }
    }
    if (ok) removable.push(guest.id);
  }
  if (removable.length) {
    await deps.db.delete(queryLogs).where(inArray(queryLogs.userId, removable));
    await deps.db.delete(users).where(inArray(users.id, removable));
  }
  return { guests: removable.length, documents: docCount, storageErrors };
}

/** How long sign-in and usage records (which hold IP addresses) are kept. */
export const EVENT_RETENTION_DAYS = 30;

/**
 * Deletes auth_events and usage_events older than the retention period. They hold IP
 * addresses and user agents, needed only for recent security review and daily quotas.
 */
export async function pruneOldEvents(
  db: Db,
  now: Date,
  days = EVENT_RETENTION_DAYS,
): Promise<{ authEvents: number; usageEvents: number }> {
  const cutoff = new Date(now.getTime() - days * 24 * 3_600_000);
  const auth = await db
    .delete(authEvents)
    .where(lt(authEvents.createdAt, cutoff))
    .returning({ id: authEvents.id });
  const usage = await db
    .delete(usageEvents)
    .where(lt(usageEvents.createdAt, cutoff))
    .returning({ id: usageEvents.id });
  return { authEvents: auth.length, usageEvents: usage.length };
}
