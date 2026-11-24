import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  decryptSecret,
  deriveAuthKeys,
  encryptSecret,
  parseMasterKey,
} from '../src/auth/crypto.js';
import {
  base32Decode,
  base32Encode,
  generateTotpSecret,
  hotp,
  otpauthUri,
  timeStep,
  verifyTotp,
} from '../src/auth/totp.js';

const RFC_SECRET = Buffer.from('12345678901234567890', 'ascii');

describe('HOTP / TOTP', () => {
  it('matches the RFC 4226 test vectors', () => {
    const expected = ['755224', '287082', '359152', '969429', '338314', '254676'];
    expected.forEach((code, counter) => {
      expect(hotp(RFC_SECRET, counter)).toBe(code);
    });
  });

  it('matches the RFC 6238 SHA-1 vectors (last 6 digits)', () => {
    const at = (seconds: number) => hotp(RFC_SECRET, timeStep(new Date(seconds * 1000)));
    expect(at(59)).toBe('287082');
    expect(at(1111111109)).toBe('081804');
    expect(at(1234567890)).toBe('005924');
    expect(at(2000000000)).toBe('279037');
  });

  it('accepts one step of clock drift either way, and nothing further', () => {
    const secret = generateTotpSecret();
    const now = new Date('2026-11-24T12:00:15Z');
    const step = timeStep(now);
    const codeAt = (s: number) => hotp(base32Decode(secret), s);
    expect(verifyTotp(secret, codeAt(step), now)).toBe(step);
    expect(verifyTotp(secret, codeAt(step - 1), now)).toBe(step - 1);
    expect(verifyTotp(secret, codeAt(step + 1), now)).toBe(step + 1);
    expect(verifyTotp(secret, codeAt(step - 2), now)).toBeNull();
    expect(verifyTotp(secret, 'abcdef', now)).toBeNull();
    expect(verifyTotp(secret, '1234567', now)).toBeNull();
  });

  it('round-trips base32 and builds a standard otpauth URI', () => {
    const bytes = randomBytes(20);
    expect(base32Decode(base32Encode(bytes))).toEqual(bytes);
    expect(generateTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
    const uri = otpauthUri('JBSWY3DPEHPK3PXP', 'a@b.fi', 'FinSmartDoc');
    expect(uri).toBe(
      'otpauth://totp/FinSmartDoc%3Aa%40b.fi?secret=JBSWY3DPEHPK3PXP&issuer=FinSmartDoc&algorithm=SHA1&digits=6&period=30',
    );
  });
});

describe('secret encryption', () => {
  const keys = deriveAuthKeys(randomBytes(32));

  it('round-trips and uses a fresh IV every time', () => {
    const a = encryptSecret(keys.totp, 'JBSWY3DPEHPK3PXP', 'totp:u1');
    const b = encryptSecret(keys.totp, 'JBSWY3DPEHPK3PXP', 'totp:u1');
    expect(a).not.toBe(b);
    expect(a).not.toContain('JBSWY3DPEHPK3PXP');
    expect(decryptSecret(keys.totp, a, 'totp:u1')).toBe('JBSWY3DPEHPK3PXP');
  });

  it('refuses tampered ciphertext, another context and another key', () => {
    const sealed = encryptSecret(keys.totp, 'JBSWY3DPEHPK3PXP', 'totp:u1');
    const parts = sealed.split('.');
    const ct = Buffer.from(parts[2] ?? '', 'base64url');
    ct[0] = (ct[0] ?? 0) ^ 1;
    const tampered = [parts[0], parts[1], ct.toString('base64url'), parts[3]].join('.');
    expect(() => decryptSecret(keys.totp, tampered, 'totp:u1')).toThrow();
    expect(() => decryptSecret(keys.totp, sealed, 'totp:u2')).toThrow();
    expect(() => decryptSecret(keys.recoveryCodes, sealed, 'totp:u1')).toThrow();
  });

  it('derives distinct subkeys and validates the master key length', () => {
    expect(keys.totp.equals(keys.recoveryCodes)).toBe(false);
    expect(() => parseMasterKey(randomBytes(16).toString('base64'))).toThrow(/32 bytes/);
    expect(parseMasterKey(randomBytes(32).toString('base64'))).toHaveLength(32);
  });
});
