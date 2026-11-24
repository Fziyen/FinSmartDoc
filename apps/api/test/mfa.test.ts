import { FakeEmbeddingProvider, FakeLlmProvider } from '@finsmartdoc/core';
import { EMBEDDING_DIMENSIONS, authEvents, recoveryCodes, users } from '@finsmartdoc/db';
import { startTestDatabase, type TestDatabase } from '@finsmartdoc/db/testing';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AuthConfig } from '../src/auth/config.js';
import { base32Decode, hotp, timeStep } from '../src/auth/totp.js';
import { buildServer } from '../src/server.js';
import {
  MemoryQueue,
  MemoryStorage,
  TEST_ORIGIN,
  testAuthConfig,
  testDemoLimits,
  testRateLimits,
} from './helpers.js';

let tdb: TestDatabase;
let app: FastifyInstance;
let clock: Date;

const SESSION = '__Host-fsd_session';
const MFA = '__Host-fsd_mfa';
const PASSWORD = 'correct horse battery staple';
const EMAIL = 'mia@example.test';

beforeAll(async () => {
  tdb = await startTestDatabase();
});
afterAll(async () => {
  await tdb.stop();
});

async function makeApp(auth: Partial<AuthConfig> = {}) {
  return buildServer({
    db: tdb.db,
    storage: new MemoryStorage(),
    queue: new MemoryQueue(),
    embedder: new FakeEmbeddingProvider({ dimensions: EMBEDDING_DIMENSIONS }),
    llm: new FakeLlmProvider(),
    now: () => clock,
    cloudLlm: null,
    config: {
      maxUploadBytes: 1024 * 1024,
      retrieval: { topK: 8, candidates: 40, rrfK: 60 },
      auth: { ...testAuthConfig, ...auth },
      rateLimits: testRateLimits,
      demo: testDemoLimits,
    },
  });
}

beforeEach(async () => {
  await tdb.truncate();
  clock = new Date('2026-11-24T12:00:05Z');
  app = await makeApp();
});

function cookie(res: LightMyRequestResponse, name: string): string {
  const c = res.cookies.find((x) => x.name === name);
  if (!c?.value) throw new Error(`no ${name} cookie`);
  return c.value;
}

function post(url: string, payload: object, cookies: Record<string, string> = {}) {
  const cookieHeader = Object.entries(cookies)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
  return app.inject({
    method: 'POST',
    url,
    payload,
    headers: { origin: TEST_ORIGIN, ...(cookieHeader ? { cookie: cookieHeader } : {}) },
  });
}

const codeFor = (secret: string, offsetSteps = 0) =>
  hotp(base32Decode(secret), timeStep(clock) + offsetSteps);

const advanceSteps = (n: number) => {
  clock = new Date(clock.getTime() + n * 30_000);
};

/** Signs up and turns 2FA on; returns the session, TOTP secret and recovery codes. */
async function enrolled() {
  const signup = await post('/auth/signup', {
    email: EMAIL,
    password: PASSWORD,
    displayName: 'Mia',
  });
  const session = cookie(signup, SESSION);
  const setup = await post('/auth/2fa/setup', { password: PASSWORD }, { [SESSION]: session });
  expect(setup.statusCode).toBe(200);
  const { secret } = setup.json<{ secret: string }>();
  const enable = await post('/auth/2fa/enable', { code: codeFor(secret) }, { [SESSION]: session });
  expect(enable.statusCode).toBe(200);
  const { recoveryCodes: codes } = enable.json<{ recoveryCodes: string[] }>();
  advanceSteps(1); // the enrollment code's step is used up
  return { session, secret, codes };
}

async function startLogin() {
  const res = await post('/auth/login', { email: EMAIL, password: PASSWORD });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ mfaRequired: true });
  expect(res.cookies.find((c) => c.name === SESSION)).toBeUndefined();
  const mfa = res.cookies.find((c) => c.name === MFA);
  expect(mfa).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
  return cookie(res, MFA);
}

describe('2FA enrollment', () => {
  it('needs the password, shows a QR code, and stores the secret encrypted', async () => {
    const signup = await post('/auth/signup', {
      email: EMAIL,
      password: PASSWORD,
      displayName: 'Mia',
    });
    const session = cookie(signup, SESSION);
    const bad = await post(
      '/auth/2fa/setup',
      { password: 'not my password!' },
      { [SESSION]: session },
    );
    expect(bad.statusCode).toBe(401);

    const setup = await post('/auth/2fa/setup', { password: PASSWORD }, { [SESSION]: session });
    const body = setup.json<{ secret: string; otpauthUri: string; qrDataUrl: string }>();
    expect(body.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(body.otpauthUri).toContain(`secret=${body.secret}`);
    expect(body.qrDataUrl).toMatch(/^data:image\/svg\+xml;base64,/);

    const [user] = await tdb.db.select().from(users);
    expect(user?.totpPendingSecretEnc).toMatch(/^v1\./);
    expect(user?.totpPendingSecretEnc).not.toContain(body.secret);
    expect(user?.totpSecretEnc).toBeNull();
  });

  it('turns on only with a valid code and returns 10 one-time recovery codes', async () => {
    const signup = await post('/auth/signup', {
      email: EMAIL,
      password: PASSWORD,
      displayName: 'Mia',
    });
    const session = cookie(signup, SESSION);
    const { secret } = (
      await post('/auth/2fa/setup', { password: PASSWORD }, { [SESSION]: session })
    ).json<{
      secret: string;
    }>();
    const wrong = await post(
      '/auth/2fa/enable',
      { code: codeFor(secret, 5) },
      { [SESSION]: session },
    );
    expect(wrong.statusCode).toBe(401);

    const ok = await post('/auth/2fa/enable', { code: codeFor(secret) }, { [SESSION]: session });
    const { recoveryCodes: codes } = ok.json<{ recoveryCodes: string[] }>();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);

    const stored = await tdb.db.select().from(recoveryCodes);
    expect(stored).toHaveLength(10);
    expect(JSON.stringify(stored)).not.toContain(codes[0]?.replace('-', '') ?? '');

    const status = await app.inject({
      method: 'GET',
      url: '/auth/2fa',
      headers: { cookie: `${SESSION}=${session}` },
    });
    expect(status.json()).toMatchObject({
      available: true,
      enabled: true,
      recoveryCodesRemaining: 10,
    });
  });

  it('is unavailable without an encryption key', async () => {
    app = await makeApp({ keys: null });
    const signup = await post('/auth/signup', {
      email: EMAIL,
      password: PASSWORD,
      displayName: 'Mia',
    });
    const res = await post(
      '/auth/2fa/setup',
      { password: PASSWORD },
      { [SESSION]: cookie(signup, SESSION) },
    );
    expect(res.statusCode).toBe(503);
  });
});

describe('2FA login', () => {
  it('requires the second step, then issues a session', async () => {
    const { secret } = await enrolled();
    const mfa = await startLogin();
    const res = await post('/auth/login/2fa', { code: codeFor(secret) }, { [MFA]: mfa });
    expect(res.statusCode).toBe(200);
    const session = cookie(res, SESSION);
    const me = await app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: { cookie: `${SESSION}=${session}` },
    });
    expect(me.statusCode).toBe(200);
    // The challenge is single-use.
    advanceSteps(1);
    expect(
      (await post('/auth/login/2fa', { code: codeFor(secret) }, { [MFA]: mfa })).statusCode,
    ).toBe(401);
  });

  it('refuses a replayed code', async () => {
    const { secret } = await enrolled();
    const code = codeFor(secret);
    expect(
      (await post('/auth/login/2fa', { code }, { [MFA]: await startLogin() })).statusCode,
    ).toBe(200);
    const replay = await post('/auth/login/2fa', { code }, { [MFA]: await startLogin() });
    expect(replay.statusCode).toBe(401);
    expect(replay.json()).toMatchObject({ error: { code: 'invalid_code' } });
  });

  it('accepts each recovery code once, in any case and spacing', async () => {
    const { codes } = await enrolled();
    const code = codes[0] ?? '';
    const messy = ` ${code.toUpperCase().replace('-', ' ')} `;
    expect(
      (await post('/auth/login/2fa', { recoveryCode: messy }, { [MFA]: await startLogin() }))
        .statusCode,
    ).toBe(200);
    expect(
      (await post('/auth/login/2fa', { recoveryCode: code }, { [MFA]: await startLogin() }))
        .statusCode,
    ).toBe(401);
    const types = (await tdb.db.select().from(authEvents)).map((e) => e.type);
    expect(types).toContain('recovery_code_used');
  });

  it('caps attempts per challenge and needs the password again afterwards', async () => {
    const { secret } = await enrolled();
    const mfa = await startLogin();
    for (let i = 0; i < 4; i++) {
      const res = await post('/auth/login/2fa', { code: '000000' }, { [MFA]: mfa });
      expect(res.json()).toMatchObject({ error: { code: 'invalid_code' } });
    }
    const fifth = await post('/auth/login/2fa', { code: '000000' }, { [MFA]: mfa });
    expect(fifth.json()).toMatchObject({ error: { code: 'mfa_challenge_expired' } });
    const right = await post('/auth/login/2fa', { code: codeFor(secret) }, { [MFA]: mfa });
    expect(right.json()).toMatchObject({ error: { code: 'mfa_challenge_expired' } });
  });

  it('counts wrong codes toward the account lockout', async () => {
    const { secret } = await enrolled();
    // 4 failures on one challenge, 1 on the next = the lockout threshold of 5.
    let mfa = await startLogin();
    for (let i = 0; i < 4; i++) await post('/auth/login/2fa', { code: '000000' }, { [MFA]: mfa });
    mfa = await startLogin();
    await post('/auth/login/2fa', { code: '000000' }, { [MFA]: mfa });
    const [user] = await tdb.db.select().from(users);
    expect(user?.lockedUntil?.getTime()).toBeGreaterThan(clock.getTime());
    // Locked: even the right password and code do not get in.
    const login = await post('/auth/login', { email: EMAIL, password: PASSWORD });
    expect(login.statusCode).toBe(401);
    expect(
      (await post('/auth/login/2fa', { code: codeFor(secret) }, { [MFA]: mfa })).statusCode,
    ).toBe(401);
  });

  it('expires the challenge after five minutes', async () => {
    const { secret } = await enrolled();
    const mfa = await startLogin();
    clock = new Date(clock.getTime() + 5 * 60_000 + 1000);
    const res = await post('/auth/login/2fa', { code: codeFor(secret) }, { [MFA]: mfa });
    expect(res.json()).toMatchObject({ error: { code: 'mfa_challenge_expired' } });
  });

  it('rejects the second step without a challenge cookie', async () => {
    const res = await post('/auth/login/2fa', { code: '123456' });
    expect(res.statusCode).toBe(401);
  });
});

describe('2FA management', () => {
  it('turning it off needs the password and a code', async () => {
    const { session, secret } = await enrolled();
    const noCode = await post(
      '/auth/2fa/disable',
      { password: PASSWORD, code: '000000' },
      { [SESSION]: session },
    );
    expect(noCode.statusCode).toBe(401);
    const res = await post(
      '/auth/2fa/disable',
      { password: PASSWORD, code: codeFor(secret) },
      { [SESSION]: session },
    );
    expect(res.statusCode).toBe(204);
    expect(await tdb.db.select().from(recoveryCodes)).toEqual([]);
    const login = await post('/auth/login', { email: EMAIL, password: PASSWORD });
    expect(login.json()).toMatchObject({ mfaRequired: false });
  });

  it('regenerating recovery codes invalidates the old ones', async () => {
    const { session, secret, codes } = await enrolled();
    const res = await post(
      '/auth/2fa/recovery-codes',
      { password: PASSWORD, code: codeFor(secret) },
      { [SESSION]: session },
    );
    const fresh = res.json<{ recoveryCodes: string[] }>().recoveryCodes;
    expect(fresh).toHaveLength(10);
    const old = await post(
      '/auth/login/2fa',
      { recoveryCode: codes[1] ?? '' },
      { [MFA]: await startLogin() },
    );
    expect(old.statusCode).toBe(401);
    const ok = await post(
      '/auth/login/2fa',
      { recoveryCode: fresh[0] ?? '' },
      { [MFA]: await startLogin() },
    );
    expect(ok.statusCode).toBe(200);
  });
});
