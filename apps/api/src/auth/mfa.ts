import { randomInt } from 'node:crypto';
import {
  and,
  eq,
  isNull,
  loginChallenges,
  recoveryCodes,
  sql,
  users,
  type Db,
} from '@finsmartdoc/db';
import QRCode from 'qrcode';
import { AppError } from '../errors.js';
import type { AuthConfig } from './config.js';
import { decryptSecret, encryptSecret, hmacHex, type AuthKeys } from './crypto.js';
import { verifyPassword } from './password.js';
import { recordAuthEvent, registerFailure, type AuthDeps } from './service.js';
import { createSession, type ClientInfo } from './sessions.js';
import { generateSessionToken, hashSessionToken, isWellFormedToken } from './tokens.js';
import { generateTotpSecret, otpauthUri, verifyTotp } from './totp.js';

export const ISSUER = 'FinSmartDoc';
export const CHALLENGE_TTL_MS = 5 * 60_000;
export const CHALLENGE_MAX_ATTEMPTS = 5;
export const RECOVERY_CODE_COUNT = 10;

/** No 0/O/1/l/i, so codes survive being read aloud or written down. 10 chars = 50 bits. */
const RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

const totpContext = (userId: string) => `totp:${userId}`;

export function requireKeys(config: AuthConfig): AuthKeys {
  if (!config.keys) {
    throw new AppError(
      503,
      'mfa_unavailable',
      'Two-factor sign-in is not configured on this server (AUTH_ENCRYPTION_KEY).',
    );
  }
  return config.keys;
}

export function normalizeRecoveryCode(code: string): string {
  return code.toLowerCase().replace(/[\s-]/g, '');
}

function generateRecoveryCode(): string {
  let s = '';
  for (let i = 0; i < 10; i++) s += RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)] ?? '';
  return `${s.slice(0, 5)}-${s.slice(5)}`;
}

const wrongPassword = () => new AppError(401, 'invalid_password', 'The password is incorrect.');
const wrongCode = () =>
  new AppError(401, 'invalid_code', 'That code is not valid. Check your authenticator app.');

async function loadUser(db: Db, userId: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new AppError(401, 'unauthorized', 'Sign in to continue.');
  return user;
}

/** Step-up check before changing 2FA settings. Wrong guesses count toward lockout. */
async function confirmPassword(
  deps: AuthDeps,
  userId: string,
  password: string,
  client: ClientInfo,
) {
  const user = await loadUser(deps.db, userId);
  if (!user.passwordHash || !(await verifyPassword(user.passwordHash, password))) {
    await registerFailure(deps, user.id, user.emailNormalized, client);
    throw wrongPassword();
  }
  return user;
}

/**
 * Accepts the current TOTP code once: the step is stored and an equal or older step is
 * refused, so an intercepted code cannot be replayed within its 90-second window.
 */
async function consumeTotp(
  deps: AuthDeps,
  user: { id: string; totpSecretEnc: string | null },
  code: string,
): Promise<boolean> {
  if (!user.totpSecretEnc) return false;
  const keys = requireKeys(deps.config);
  const secret = decryptSecret(keys.totp, user.totpSecretEnc, totpContext(user.id));
  const step = verifyTotp(secret, code, deps.now());
  if (step === null) return false;
  const updated = await deps.db
    .update(users)
    .set({ totpLastStep: step })
    .where(
      and(
        eq(users.id, user.id),
        sql`(${users.totpLastStep} IS NULL OR ${users.totpLastStep} < ${step})`,
      ),
    )
    .returning({ id: users.id });
  return updated.length === 1;
}

async function consumeRecoveryCode(deps: AuthDeps, userId: string, code: string): Promise<boolean> {
  const keys = requireKeys(deps.config);
  const hash = hmacHex(keys.recoveryCodes, normalizeRecoveryCode(code));
  const used = await deps.db
    .update(recoveryCodes)
    .set({ usedAt: deps.now() })
    .where(
      and(
        eq(recoveryCodes.userId, userId),
        eq(recoveryCodes.codeHash, hash),
        isNull(recoveryCodes.usedAt),
      ),
    )
    .returning({ id: recoveryCodes.id });
  return used.length === 1;
}

async function replaceRecoveryCodes(deps: AuthDeps, userId: string): Promise<string[]> {
  const keys = requireKeys(deps.config);
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, generateRecoveryCode);
  await deps.db.transaction(async (tx) => {
    await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId));
    await tx.insert(recoveryCodes).values(
      codes.map((c) => ({
        userId,
        codeHash: hmacHex(keys.recoveryCodes, normalizeRecoveryCode(c)),
      })),
    );
  });
  return codes;
}

export async function mfaStatus(deps: AuthDeps, userId: string) {
  const user = await loadUser(deps.db, userId);
  const [remaining] = await deps.db
    .select({ n: sql<number>`count(*)::int` })
    .from(recoveryCodes)
    .where(and(eq(recoveryCodes.userId, userId), isNull(recoveryCodes.usedAt)));
  return {
    available: deps.config.keys !== null,
    enabled: user.totpSecretEnc !== null,
    enabledAt: user.totpEnabledAt?.toISOString() ?? null,
    recoveryCodesRemaining: user.totpSecretEnc ? (remaining?.n ?? 0) : 0,
  };
}

/** Starts enrollment: a fresh secret is stored (encrypted) as pending until confirmed. */
export async function beginTotpSetup(
  deps: AuthDeps,
  userId: string,
  password: string,
  client: ClientInfo,
) {
  const keys = requireKeys(deps.config);
  const user = await confirmPassword(deps, userId, password, client);
  if (user.totpSecretEnc) throw new AppError(409, 'mfa_already_enabled', '2FA is already on.');
  const secret = generateTotpSecret();
  await deps.db
    .update(users)
    .set({ totpPendingSecretEnc: encryptSecret(keys.totp, secret, totpContext(user.id)) })
    .where(eq(users.id, user.id));
  const uri = otpauthUri(secret, user.email, ISSUER);
  const svg = await QRCode.toString(uri, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 });
  return {
    secret,
    otpauthUri: uri,
    qrDataUrl: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`,
  };
}

/** Confirms enrollment with a first code and returns the recovery codes, shown once. */
export async function confirmTotpSetup(
  deps: AuthDeps,
  userId: string,
  code: string,
  client: ClientInfo,
): Promise<string[]> {
  const keys = requireKeys(deps.config);
  const user = await loadUser(deps.db, userId);
  if (user.totpSecretEnc) throw new AppError(409, 'mfa_already_enabled', '2FA is already on.');
  if (!user.totpPendingSecretEnc)
    throw new AppError(400, 'mfa_setup_missing', 'Start the 2FA setup first.');
  const secret = decryptSecret(keys.totp, user.totpPendingSecretEnc, totpContext(user.id));
  const step = verifyTotp(secret, code, deps.now());
  if (step === null) throw wrongCode();
  await deps.db
    .update(users)
    .set({
      totpSecretEnc: user.totpPendingSecretEnc,
      totpPendingSecretEnc: null,
      totpEnabledAt: deps.now(),
      totpLastStep: step,
    })
    .where(eq(users.id, user.id));
  const codes = await replaceRecoveryCodes(deps, user.id);
  await recordAuthEvent(deps.db, 'mfa_enabled', client, { userId: user.id });
  return codes;
}

/** A second factor for sensitive changes: a TOTP code or an unused recovery code. */
async function confirmSecondFactor(
  deps: AuthDeps,
  user: { id: string; totpSecretEnc: string | null },
  code: string,
): Promise<void> {
  const ok = /^\s*\d{3}\s?\d{3}\s*$/.test(code)
    ? await consumeTotp(deps, user, code)
    : await consumeRecoveryCode(deps, user.id, code);
  if (!ok) throw wrongCode();
}

export async function disableTotp(
  deps: AuthDeps,
  userId: string,
  input: { password: string; code: string },
  client: ClientInfo,
): Promise<void> {
  requireKeys(deps.config);
  const user = await confirmPassword(deps, userId, input.password, client);
  if (!user.totpSecretEnc) throw new AppError(409, 'mfa_not_enabled', '2FA is not on.');
  await confirmSecondFactor(deps, user, input.code);
  await deps.db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({
        totpSecretEnc: null,
        totpPendingSecretEnc: null,
        totpEnabledAt: null,
        totpLastStep: null,
      })
      .where(eq(users.id, user.id));
    await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, user.id));
  });
  await recordAuthEvent(deps.db, 'mfa_disabled', client, { userId: user.id });
}

export async function regenerateRecoveryCodes(
  deps: AuthDeps,
  userId: string,
  input: { password: string; code: string },
  client: ClientInfo,
): Promise<string[]> {
  requireKeys(deps.config);
  const user = await confirmPassword(deps, userId, input.password, client);
  if (!user.totpSecretEnc) throw new AppError(409, 'mfa_not_enabled', '2FA is not on.');
  await confirmSecondFactor(deps, user, input.code);
  const codes = await replaceRecoveryCodes(deps, user.id);
  await recordAuthEvent(deps.db, 'recovery_codes_regenerated', client, { userId: user.id });
  return codes;
}

// ---------------------------------------------------------------------------
// Login challenge: password accepted, second factor pending
// ---------------------------------------------------------------------------

export async function createLoginChallenge(
  deps: AuthDeps,
  userId: string,
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateSessionToken();
  const expiresAt = new Date(deps.now().getTime() + CHALLENGE_TTL_MS);
  await deps.db.transaction(async (tx) => {
    // One open challenge per user.
    await tx.delete(loginChallenges).where(eq(loginChallenges.userId, userId));
    await tx
      .insert(loginChallenges)
      .values({ tokenHash: hashSessionToken(token), userId, expiresAt });
  });
  return { token, expiresAt };
}

export const challengeExpired = () =>
  new AppError(
    401,
    'mfa_challenge_expired',
    'The sign-in attempt expired. Enter your password again.',
  );

/** Completes a login with a TOTP or recovery code and returns a full session. */
export async function completeLoginChallenge(
  deps: AuthDeps,
  token: string | null,
  input: { code?: string | undefined; recoveryCode?: string | undefined },
  client: ClientInfo,
) {
  if (!token || !isWellFormedToken(token)) throw challengeExpired();
  const [challenge] = await deps.db
    .select()
    .from(loginChallenges)
    .where(eq(loginChallenges.tokenHash, hashSessionToken(token)))
    .limit(1);
  const now = deps.now();
  if (!challenge || challenge.expiresAt <= now || challenge.attempts >= CHALLENGE_MAX_ATTEMPTS) {
    if (challenge)
      await deps.db.delete(loginChallenges).where(eq(loginChallenges.id, challenge.id));
    throw challengeExpired();
  }
  const user = await loadUser(deps.db, challenge.userId);
  if (user.lockedUntil && user.lockedUntil > now) {
    await deps.db.delete(loginChallenges).where(eq(loginChallenges.id, challenge.id));
    throw challengeExpired();
  }

  const viaRecovery = input.recoveryCode !== undefined;
  const ok = viaRecovery
    ? await consumeRecoveryCode(deps, user.id, input.recoveryCode ?? '')
    : await consumeTotp(deps, user, input.code ?? '');

  if (!ok) {
    const [updated] = await deps.db
      .update(loginChallenges)
      .set({ attempts: sql`${loginChallenges.attempts} + 1` })
      .where(eq(loginChallenges.id, challenge.id))
      .returning({ attempts: loginChallenges.attempts });
    await recordAuthEvent(deps.db, 'mfa_failure', client, {
      userId: user.id,
      email: user.emailNormalized,
    });
    await registerFailure(deps, user.id, user.emailNormalized, client, false);
    if ((updated?.attempts ?? CHALLENGE_MAX_ATTEMPTS) >= CHALLENGE_MAX_ATTEMPTS) {
      await deps.db.delete(loginChallenges).where(eq(loginChallenges.id, challenge.id));
      throw challengeExpired();
    }
    throw wrongCode();
  }

  await deps.db.delete(loginChallenges).where(eq(loginChallenges.id, challenge.id));
  await deps.db
    .update(users)
    .set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: now })
    .where(eq(users.id, user.id));
  if (viaRecovery)
    await recordAuthEvent(deps.db, 'recovery_code_used', client, { userId: user.id });
  await recordAuthEvent(deps.db, 'login_success', client, {
    userId: user.id,
    email: user.emailNormalized,
  });
  const session = await createSession(deps, user.id, client);
  return {
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      kind: user.kind,
      expiresAt: user.expiresAt,
    },
    ...session,
  };
}
