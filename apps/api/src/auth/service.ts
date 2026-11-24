import { authEvents, eq, sql, users, type Db } from '@finsmartdoc/db';
import { AppError } from '../errors.js';
import type { AuthConfig } from './config.js';
import {
  hashPassword,
  needsRehash,
  passwordPolicyViolation,
  verifyAgainstDummy,
  verifyPassword,
} from './password.js';
import { createSession, type AuthUser, type ClientInfo } from './sessions.js';

export interface AuthDeps {
  db: Db;
  config: AuthConfig;
  now: () => Date;
}

type AuthEventType = (typeof authEvents.$inferInsert)['type'];

/** One message for every login failure, so responses never reveal whether an email is registered. */
export const INVALID_CREDENTIALS = 'Incorrect email or password.';

export const invalidCredentials = () =>
  new AppError(401, 'invalid_credentials', INVALID_CREDENTIALS);

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function recordAuthEvent(
  db: Db,
  type: AuthEventType,
  client: ClientInfo,
  fields: { userId?: string | null; email?: string | null } = {},
): Promise<void> {
  await db.insert(authEvents).values({
    type,
    userId: fields.userId ?? null,
    email: fields.email ?? null,
    ip: client.ip,
    userAgent: client.userAgent?.slice(0, 512) ?? null,
  });
}

export interface SignedIn {
  user: AuthUser;
  token: string;
  expiresAt: Date;
}

export async function signUp(
  deps: AuthDeps,
  input: { email: string; password: string; displayName: string },
  client: ClientInfo,
): Promise<SignedIn> {
  if (!deps.config.signupEnabled)
    throw new AppError(403, 'signup_disabled', 'Sign-up is turned off on this server.');

  const emailNormalized = normalizeEmail(input.email);
  const violation = passwordPolicyViolation(input.password, emailNormalized);
  if (violation) throw new AppError(400, 'weak_password', violation);

  const passwordHash = await hashPassword(input.password);
  const [user] = await deps.db
    .insert(users)
    .values({
      email: input.email.trim(),
      emailNormalized,
      displayName: input.displayName,
      passwordHash,
    })
    .onConflictDoNothing({ target: users.emailNormalized })
    .returning({ id: users.id, email: users.email, displayName: users.displayName });
  if (!user) {
    // Without an email channel there is no enumeration-proof way to say this; the
    // sign-up rate limit bounds how fast addresses can be probed (ADR 0008).
    throw new AppError(409, 'email_taken', 'An account with this email already exists.');
  }

  await recordAuthEvent(deps.db, 'signup', client, { userId: user.id, email: emailNormalized });
  const session = await createSession(deps, user.id, client);
  return { user, ...session };
}

export async function logIn(
  deps: AuthDeps,
  input: { email: string; password: string },
  client: ClientInfo,
): Promise<SignedIn> {
  const emailNormalized = normalizeEmail(input.email);
  const [account] = await deps.db
    .select()
    .from(users)
    .where(eq(users.emailNormalized, emailNormalized))
    .limit(1);

  if (!account?.passwordHash) {
    await verifyAgainstDummy(input.password);
    await recordAuthEvent(deps.db, 'login_failure', client, { email: emailNormalized });
    throw invalidCredentials();
  }

  const now = deps.now();
  const locked = account.lockedUntil !== null && account.lockedUntil > now;
  // Verify even while locked, so a locked account answers in the same time as any other.
  const ok = await verifyPassword(account.passwordHash, input.password);

  if (locked) {
    await recordAuthEvent(deps.db, 'login_locked', client, {
      userId: account.id,
      email: emailNormalized,
    });
    throw invalidCredentials();
  }

  if (!ok) {
    // Atomic increment, so parallel guesses cannot slip past the threshold.
    const [updated] = await deps.db
      .update(users)
      .set({ failedLoginCount: sql`${users.failedLoginCount} + 1` })
      .where(eq(users.id, account.id))
      .returning({ failedLoginCount: users.failedLoginCount });
    const failures = updated?.failedLoginCount ?? account.failedLoginCount + 1;
    if (failures >= deps.config.lockoutThreshold) {
      await deps.db
        .update(users)
        .set({
          failedLoginCount: 0,
          lockedUntil: new Date(now.getTime() + deps.config.lockoutMs),
        })
        .where(eq(users.id, account.id));
    }
    await recordAuthEvent(deps.db, 'login_failure', client, {
      userId: account.id,
      email: emailNormalized,
    });
    throw invalidCredentials();
  }

  await deps.db
    .update(users)
    .set({
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: now,
      // Transparently upgrade hashes made with older, weaker parameters.
      ...(needsRehash(account.passwordHash)
        ? { passwordHash: await hashPassword(input.password) }
        : {}),
    })
    .where(eq(users.id, account.id));
  await recordAuthEvent(deps.db, 'login_success', client, {
    userId: account.id,
    email: emailNormalized,
  });

  const session = await createSession(deps, account.id, client);
  return {
    user: { id: account.id, email: account.email, displayName: account.displayName },
    ...session,
  };
}
