import { createHash } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import { FakeEmbeddingProvider, FakeLlmProvider } from '@finsmartdoc/core';
import { EMBEDDING_DIMENSIONS, authEvents, eq, sessions, users } from '@finsmartdoc/db';
import { startTestDatabase, type TestDatabase } from '@finsmartdoc/db/testing';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AuthConfig } from '../src/auth/config.js';
import { ARGON2_PARAMS } from '../src/auth/password.js';
import { buildServer, type RateLimits } from '../src/server.js';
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

const COOKIE = '__Host-fsd_session';
const PASSWORD = 'correct horse battery staple';
const ALICE = { email: 'Alice@Example.test', password: PASSWORD, displayName: 'Alice' };

beforeAll(async () => {
  tdb = await startTestDatabase();
});
afterAll(async () => {
  await tdb.stop();
});

async function makeApp(
  overrides: { auth?: Partial<AuthConfig>; rateLimits?: Partial<RateLimits> } = {},
): Promise<FastifyInstance> {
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
      auth: { ...testAuthConfig, ...overrides.auth },
      rateLimits: { ...testRateLimits, ...overrides.rateLimits },
      demo: testDemoLimits,
    },
  });
}

beforeEach(async () => {
  await tdb.truncate();
  clock = new Date('2026-11-24T12:00:00Z');
  app = await makeApp();
});

const minutes = (n: number) => n * 60_000;

function advance(ms: number) {
  clock = new Date(clock.getTime() + ms);
}

function post(url: string, payload?: object, headers: Record<string, string> = {}) {
  return app.inject({
    method: 'POST',
    url,
    headers: { origin: TEST_ORIGIN, ...headers },
    ...(payload ? { payload } : {}),
  });
}

/** The raw session token from a response's Set-Cookie header. */
function sessionToken(res: LightMyRequestResponse): string {
  const c = res.cookies.find((x) => x.name === COOKIE);
  if (!c?.value) throw new Error(`no ${COOKIE} cookie in response`);
  return c.value;
}

const withSession = (token: string) => ({ cookie: `${COOKIE}=${token}` });

function me(token?: string) {
  return app.inject({
    method: 'GET',
    url: '/auth/me',
    headers: token ? withSession(token) : {},
  });
}

async function signUpAlice(): Promise<string> {
  const res = await post('/auth/signup', ALICE);
  expect(res.statusCode).toBe(201);
  return sessionToken(res);
}

describe('sign-up', () => {
  it('creates the account, signs in and sets a hardened session cookie', async () => {
    const res = await post('/auth/signup', ALICE);
    expect(res.statusCode).toBe(201);
    const { user } = res.json<{ user: { id: string; email: string; displayName: string } }>();
    expect(user).toMatchObject({ email: 'Alice@Example.test', displayName: 'Alice' });
    expect(user.id).toMatch(/^[0-9a-f-]{36}$/);

    const cookie = res.cookies.find((c) => c.name === COOKIE);
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
    expect(cookie?.domain).toBeUndefined();
    expect(cookie?.value).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const token = sessionToken(res);
    expect((await me(token)).json()).toMatchObject({ user: { displayName: 'Alice' } });
  });

  it('stores an Argon2id hash and only a SHA-256 of the session token', async () => {
    const token = await signUpAlice();
    const [user] = await tdb.db.select().from(users);
    expect(user?.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(user?.passwordHash).not.toContain(PASSWORD);
    expect(user?.emailNormalized).toBe('alice@example.test');

    const [session] = await tdb.db.select().from(sessions);
    expect(session?.tokenHash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(JSON.stringify(session)).not.toContain(token);
  });

  it('rejects weak passwords, bad emails and control characters in names', async () => {
    for (const body of [
      { ...ALICE, password: 'short' },
      { ...ALICE, password: 'password1234' },
      { ...ALICE, password: 'aaaaaaaaaaaaaaaa' },
      { ...ALICE, password: 'alice-secret-2026' },
      { ...ALICE, password: 'x'.repeat(129) },
      { ...ALICE, email: 'not-an-email' },
      { ...ALICE, displayName: 'bad\u0007name' },
      { ...ALICE, displayName: '   ' },
    ]) {
      const res = await post('/auth/signup', body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
    }
    expect(await tdb.db.select().from(users)).toEqual([]);
  });

  it('refuses a second account for the same email in any letter case', async () => {
    await signUpAlice();
    const res = await post('/auth/signup', { ...ALICE, email: ' alice@EXAMPLE.test ' });
    expect(res.statusCode).toBe(409);
    expect(res.cookies).toEqual([]);
  });

  it('can be turned off', async () => {
    app = await makeApp({ auth: { signupEnabled: false } });
    expect((await post('/auth/signup', ALICE)).statusCode).toBe(403);
  });
});

describe('login', () => {
  it('signs in with the right password, in any email letter case', async () => {
    await signUpAlice();
    const res = await post('/auth/login', { email: 'ALICE@example.TEST', password: PASSWORD });
    expect(res.statusCode).toBe(200);
    expect((await me(sessionToken(res))).statusCode).toBe(200);
  });

  it('gives the same answer for an unknown email and a wrong password', async () => {
    await signUpAlice();
    const unknown = await post('/auth/login', { email: 'bob@example.test', password: PASSWORD });
    const wrong = await post('/auth/login', { email: ALICE.email, password: 'wrong password!!' });
    expect(unknown.statusCode).toBe(401);
    expect(wrong.statusCode).toBe(401);
    expect(unknown.json()).toEqual(wrong.json());
    expect(unknown.cookies).toEqual([]);
    expect(wrong.cookies).toEqual([]);
  });

  it('locks the account after repeated failures, even for the right password', async () => {
    await signUpAlice();
    for (let i = 0; i < testAuthConfig.lockoutThreshold; i++) {
      await post('/auth/login', { email: ALICE.email, password: `wrong password ${String(i)}` });
    }
    const locked = await post('/auth/login', { email: ALICE.email, password: PASSWORD });
    expect(locked.statusCode).toBe(401);
    expect(locked.json()).toEqual(
      (await post('/auth/login', { email: 'nobody@example.test', password: PASSWORD })).json(),
    );

    advance(testAuthConfig.lockoutMs + 1000);
    const after = await post('/auth/login', { email: ALICE.email, password: PASSWORD });
    expect(after.statusCode).toBe(200);
    const [user] = await tdb.db.select().from(users);
    expect(user).toMatchObject({ failedLoginCount: 0, lockedUntil: null });
  });

  it('issues a new session on every login and ends the one it replaces', async () => {
    const first = await signUpAlice();
    const res = await post(
      '/auth/login',
      { email: ALICE.email, password: PASSWORD },
      withSession(first),
    );
    const second = sessionToken(res);
    expect(second).not.toBe(first);
    expect((await me(first)).statusCode).toBe(401);
    expect((await me(second)).statusCode).toBe(200);
  });

  it('upgrades password hashes made with weaker parameters', async () => {
    const weak = await hash(PASSWORD, { ...ARGON2_PARAMS, memoryCost: 4096, timeCost: 1 });
    await tdb.db.insert(users).values({
      email: 'old@example.test',
      emailNormalized: 'old@example.test',
      displayName: 'Old',
      passwordHash: weak,
    });
    const res = await post('/auth/login', { email: 'old@example.test', password: PASSWORD });
    expect(res.statusCode).toBe(200);
    const [user] = await tdb.db.select().from(users);
    expect(user?.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  });

  it('is rate limited per client', async () => {
    app = await makeApp({ rateLimits: { login: { max: 3, timeWindow: 60_000 } } });
    const attempt = () =>
      post('/auth/login', { email: 'x@example.test', password: 'whatever pw 1' });
    for (let i = 0; i < 3; i++) expect((await attempt()).statusCode).toBe(401);
    const limited = await attempt();
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toMatchObject({ error: { code: 'rate_limited' } });
  });
});

describe('sessions', () => {
  it('rejects missing, malformed and unknown tokens on every protected route', async () => {
    const id = '00000000-0000-4000-8000-000000000000';
    const routes = [
      ['GET', '/auth/me'],
      ['GET', '/documents'],
      ['GET', `/documents/${id}`],
      ['GET', `/documents/${id}/file`],
      ['GET', `/documents/${id}/units`],
      ['DELETE', `/documents/${id}`],
      ['POST', '/documents'],
      ['POST', '/query'],
      ['GET', `/chunks/${id}`],
      ['POST', '/auth/logout-all'],
      ['GET', '/no-such-route'],
    ] as const;
    const tokens = [undefined, 'garbage', 'A'.repeat(43)];
    for (const [method, url] of routes) {
      for (const token of tokens) {
        const res = await app.inject({
          method,
          url,
          headers: { origin: TEST_ORIGIN, ...(token ? withSession(token) : {}) },
        });
        expect(res.statusCode, `${method} ${url} token=${String(token)}`).toBe(401);
      }
    }
  });

  it('expires after the idle timeout but slides while in use', async () => {
    const token = await signUpAlice();
    advance(testAuthConfig.sessionIdleMs - minutes(5));
    expect((await me(token)).statusCode).toBe(200);
    advance(testAuthConfig.sessionIdleMs - minutes(5));
    expect((await me(token)).statusCode).toBe(200);
    advance(testAuthConfig.sessionIdleMs + 1000);
    expect((await me(token)).statusCode).toBe(401);
    expect(await tdb.db.select().from(sessions)).toEqual([]);
  });

  it('expires at the absolute lifetime however active it is', async () => {
    const token = await signUpAlice();
    const step = testAuthConfig.sessionIdleMs / 2;
    for (let t = 0; t + step < testAuthConfig.sessionAbsoluteMs; t += step) {
      advance(step);
      if (t + 2 * step < testAuthConfig.sessionAbsoluteMs)
        expect((await me(token)).statusCode).toBe(200);
    }
    advance(step);
    expect((await me(token)).statusCode).toBe(401);
  });

  it('logout ends the session on the server and clears the cookie', async () => {
    const token = await signUpAlice();
    const res = await post('/auth/logout', undefined, withSession(token));
    expect(res.statusCode).toBe(204);
    const cleared = res.cookies.find((c) => c.name === COOKIE);
    expect(cleared?.value).toBe('');
    expect(cleared?.expires?.getTime()).toBeLessThanOrEqual(Date.now());
    // Replaying the old cookie no longer works.
    expect((await me(token)).statusCode).toBe(401);
  });

  it('logout-all ends every session of the user only', async () => {
    const a = await signUpAlice();
    const b = sessionToken(await post('/auth/login', { email: ALICE.email, password: PASSWORD }));
    const bob = sessionToken(
      await post('/auth/signup', {
        email: 'bob@example.test',
        password: PASSWORD,
        displayName: 'Bob',
      }),
    );
    expect((await post('/auth/logout-all', undefined, withSession(a))).statusCode).toBe(204);
    expect((await me(a)).statusCode).toBe(401);
    expect((await me(b)).statusCode).toBe(401);
    expect((await me(bob)).statusCode).toBe(200);
  });

  it('never returns the password hash', async () => {
    const token = await signUpAlice();
    const body = (await me(token)).body;
    expect(body).not.toMatch(/argon2|passwordHash|password_hash/i);
  });
});

describe('CSRF and headers', () => {
  it('rejects state-changing requests without an allowed Origin', async () => {
    const token = await signUpAlice();
    for (const origin of [
      undefined,
      'https://evil.example',
      'null',
      `${TEST_ORIGIN}.evil.example`,
    ]) {
      const res = await app.inject({
        method: 'POST',
        url: '/auth/logout',
        headers: { ...withSession(token), ...(origin ? { origin } : {}) },
      });
      expect(res.statusCode, String(origin)).toBe(403);
    }
    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      headers: { origin: 'https://evil.example' },
      payload: { email: ALICE.email, password: PASSWORD },
    });
    expect(login.statusCode).toBe(403);
    expect((await me(token)).statusCode).toBe(200);
  });

  it('sends security headers and forbids caching', async () => {
    const token = await signUpAlice();
    const res = await me(token);
    expect(res.headers['content-security-policy']).toBe(
      "default-src 'none';frame-ancestors 'self'",
    );
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('audit log', () => {
  it('records sign-up, logins, failures and logout without secrets', async () => {
    const token = await signUpAlice();
    await post('/auth/login', { email: ALICE.email, password: 'wrong password!!' });
    await post('/auth/login', { email: 'ghost@example.test', password: PASSWORD });
    await post('/auth/logout', undefined, withSession(token));

    const events = await tdb.db.select().from(authEvents).orderBy(authEvents.createdAt);
    expect(events.map((e) => e.type)).toEqual([
      'signup',
      'login_failure',
      'login_failure',
      'logout',
    ]);
    expect(events[2]).toMatchObject({ userId: null, email: 'ghost@example.test' });
    const serialized = JSON.stringify(events);
    expect(serialized).not.toContain(PASSWORD);
    expect(serialized).not.toContain(token);

    // Deleting the user keeps the audit trail.
    await tdb.db.delete(users).where(eq(users.emailNormalized, 'alice@example.test'));
    expect(await tdb.db.select().from(authEvents)).toHaveLength(4);
  });
});
