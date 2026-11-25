import type { Db } from '@finsmartdoc/db';
import type { ObjectStorage } from '@finsmartdoc/storage';
import { pruneExpiredSessions } from './auth/sessions.js';
import { pruneExpiredGuests, pruneOldEvents } from './demo/guests.js';

export interface MaintenanceDeps {
  db: Db;
  storage: ObjectStorage;
  now: () => Date;
  sessionIdleMs: number;
}

export interface MaintenanceReport {
  sessions: number;
  guests: number;
  guestStorageErrors: number;
  authEvents: number;
  usageEvents: number;
}

/**
 * Housekeeping: expired sessions and guests, and sign-in and usage records past their
 * retention (they hold IP addresses). Every part runs even if another fails; the
 * first failure is rethrown afterwards so it is never swallowed.
 */
export async function runMaintenance(deps: MaintenanceDeps): Promise<MaintenanceReport> {
  const [sessions, guests, events] = await Promise.allSettled([
    pruneExpiredSessions(deps.db, deps.now(), deps.sessionIdleMs),
    pruneExpiredGuests({ db: deps.db, storage: deps.storage, now: deps.now }),
    pruneOldEvents(deps.db, deps.now()),
  ]);
  const failed = [sessions, guests, events].find((r) => r.status === 'rejected');
  if (failed) throw failed.reason;
  const value = <T>(r: PromiseSettledResult<T>) => (r as PromiseFulfilledResult<T>).value;
  return {
    sessions: value(sessions),
    guests: value(guests).guests,
    guestStorageErrors: value(guests).storageErrors,
    authEvents: value(events).authEvents,
    usageEvents: value(events).usageEvents,
  };
}
