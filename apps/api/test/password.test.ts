import { describe, expect, it } from 'vitest';
import {
  hashPassword,
  needsRehash,
  passwordPolicyViolation,
  verifyAgainstDummy,
  verifyPassword,
} from '../src/auth/password.js';
import { generateSessionToken, isWellFormedToken } from '../src/auth/tokens.js';

describe('passwordPolicyViolation', () => {
  it('accepts long passphrases, including non-ASCII ones', () => {
    expect(passwordPolicyViolation('correct horse battery staple', 'a@b.fi')).toBeNull();
    expect(passwordPolicyViolation('äänekoski-öljy-hyvä', 'a@b.fi')).toBeNull();
  });

  it('counts characters, not UTF-16 code units', () => {
    const eleven =
      '\u{1F600}\u{1F601}\u{1F602}\u{1F603}\u{1F604}\u{1F605}\u{1F606}\u{1F607}\u{1F608}\u{1F609}\u{1F60A}';
    expect(eleven.length).toBe(22);
    expect(passwordPolicyViolation(eleven, 'a@b.fi')).toMatch(/at least 12/);
    expect(passwordPolicyViolation(`${eleven}\u{1F60B}`, 'a@b.fi')).toBeNull();
  });

  it('rejects short, common, repetitive and email-based passwords', () => {
    expect(passwordPolicyViolation('short', 'a@b.fi')).toMatch(/at least 12/);
    expect(passwordPolicyViolation('Salasana1234', 'a@b.fi')).toMatch(/common/);
    expect(passwordPolicyViolation('abababababab', 'a@b.fi')).toMatch(/varied/);
    expect(passwordPolicyViolation('my-matti.virtanen-pw', 'matti.virtanen@firma.fi')).toMatch(
      /email/,
    );
    expect(passwordPolicyViolation('x'.repeat(129), 'a@b.fi')).toMatch(/at most 128/);
  });
});

describe('hashPassword / verifyPassword', () => {
  it('verifies the right password and rejects others', async () => {
    const phc = await hashPassword('correct horse battery staple');
    expect(phc).toMatch(/^\$argon2id\$/);
    expect(await verifyPassword(phc, 'correct horse battery staple')).toBe(true);
    expect(await verifyPassword(phc, 'correct horse battery stapl')).toBe(false);
  });

  it('salts every hash', async () => {
    expect(await hashPassword('same password here')).not.toBe(
      await hashPassword('same password here'),
    );
  });

  it('normalizes Unicode so composed and decomposed input match', async () => {
    const phc = await hashPassword('käyttäjä-salainen'); // precomposed ä
    expect(await verifyPassword(phc, 'käyttäjä-salainen')).toBe(true); // a + combining diaeresis
  });

  it('never authenticates against a malformed stored hash', async () => {
    expect(await verifyPassword('not a hash', 'anything')).toBe(false);
    expect(await verifyAgainstDummy('anything')).toBe(false);
  });

  it('flags hashes weaker than the current parameters', async () => {
    expect(needsRehash(await hashPassword('correct horse battery staple'))).toBe(false);
    expect(needsRehash('$argon2id$v=19$m=4096,t=1,p=1$c2FsdHNhbHQ$aGFzaA')).toBe(true);
    expect(needsRehash('$2b$12$bcrypthashbcrypthashbcrypthashbcrypthash')).toBe(true);
  });
});

describe('session tokens', () => {
  it('are 256-bit, URL-safe and unique', () => {
    const tokens = new Set(Array.from({ length: 1000 }, generateSessionToken));
    expect(tokens.size).toBe(1000);
    for (const t of tokens) expect(isWellFormedToken(t)).toBe(true);
    expect(isWellFormedToken('short')).toBe(false);
    expect(isWellFormedToken(`${'A'.repeat(42)}=`)).toBe(false);
  });
});
