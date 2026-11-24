import { hash, verify } from '@node-rs/argon2';

/** `Algorithm.Argon2id`; the package exports a const enum, which verbatimModuleSyntax cannot import. */
const ARGON2ID = 2;

/**
 * Argon2id with the OWASP Password Storage Cheat Sheet minimum
 * (19 MiB memory, 2 iterations, 1 lane). Hashes are PHC strings, so the
 * parameters travel with each hash and can be raised later (see needsRehash).
 */
export const ARGON2_PARAMS = {
  algorithm: ARGON2ID,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

/**
 * NIST SP 800-63B: compare against commonly used passwords. A short list keeps the
 * repo small; the length minimum already rules out most of the top-10k list.
 */
const COMMON_PASSWORDS = new Set([
  '123456789012',
  '1234567890123',
  'qwertyuiopas',
  'qwertyuiop123',
  'password1234',
  'password12345',
  'passwordpassword',
  'iloveyou1234',
  'administrator',
  'letmein12345',
  'welcome12345',
  'changeme1234',
  'salasana1234',
  'salasana12345',
  'qwerty123456',
  'abcdefghijkl',
  'abc123abc123',
  '111111111111',
  '000000000000',
  'aaaaaaaaaaaa',
]);

/** NFKC so the same password typed on different keyboards/OSes hashes identically. */
export function normalizePassword(password: string): string {
  return password.normalize('NFKC');
}

/** Returns a human-readable reason the password is rejected, or null if it is acceptable. */
export function passwordPolicyViolation(password: string, email: string): string | null {
  const p = normalizePassword(password);
  // NIST counts each Unicode code point as one character.
  const length = Array.from(p).length;
  if (length < PASSWORD_MIN_LENGTH)
    return `Use at least ${String(PASSWORD_MIN_LENGTH)} characters.`;
  if (length > PASSWORD_MAX_LENGTH) return `Use at most ${String(PASSWORD_MAX_LENGTH)} characters.`;
  const lower = p.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) return 'This password is too common.';
  if (new Set(lower).size < 4) return 'Use more varied characters.';
  const local = email.split('@')[0]?.toLowerCase() ?? '';
  if (lower === email.toLowerCase() || (local.length >= 4 && lower.includes(local)))
    return 'Do not base the password on your email address.';
  return null;
}

export function hashPassword(password: string): Promise<string> {
  return hash(normalizePassword(password), ARGON2_PARAMS);
}

export async function verifyPassword(phc: string, password: string): Promise<boolean> {
  try {
    return await verify(phc, normalizePassword(password));
  } catch {
    // A malformed stored hash must never authenticate.
    return false;
  }
}

/** True when the stored hash was made with weaker parameters than the current ones. */
export function needsRehash(phc: string): boolean {
  const m = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$/.exec(phc);
  if (!m) return true;
  return (
    Number(m[1]) < ARGON2_PARAMS.memoryCost ||
    Number(m[2]) < ARGON2_PARAMS.timeCost ||
    Number(m[3]) !== ARGON2_PARAMS.parallelism
  );
}

let dummyHash: Promise<string> | undefined;

/**
 * Burns the same CPU time as a real verification when the account does not exist
 * (or has no password), so response time does not reveal which emails are registered.
 */
export async function verifyAgainstDummy(password: string): Promise<false> {
  dummyHash ??= hash('not-a-real-password-placeholder', ARGON2_PARAMS);
  await verifyPassword(await dummyHash, password);
  return false;
}
