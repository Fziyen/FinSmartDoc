import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ObjectNotFoundError, type ObjectStorage } from '@finsmartdoc/storage';
import type { IngestDocumentJob } from '@finsmartdoc/core';
import { users, type Db } from '@finsmartdoc/db';
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from 'fastify';
import { sessionCookieName, type AuthConfig } from '../src/auth/config.js';
import { deriveAuthKeys } from '../src/auth/crypto.js';
import { createSession } from '../src/auth/sessions.js';
import type { IngestQueue } from '../src/queue.js';
import type { DemoLimits } from '../src/demo/config.js';
import type { RateLimits } from '../src/server.js';

export class MemoryStorage implements ObjectStorage {
  readonly bucket = 'memory';
  readonly objects = new Map<string, { body: Uint8Array; contentType: string }>();
  healthy = true;

  put(key: string, body: Uint8Array, contentType: string) {
    this.objects.set(key, { body: new Uint8Array(body), contentType });
    return Promise.resolve();
  }
  get(key: string) {
    const o = this.objects.get(key);
    return o ? Promise.resolve(o.body) : Promise.reject(new ObjectNotFoundError(key));
  }
  delete(key: string) {
    this.objects.delete(key);
    return Promise.resolve();
  }
  ping() {
    return this.healthy ? Promise.resolve() : Promise.reject(new Error('storage down'));
  }
  ensureBucket() {
    return Promise.resolve();
  }
}

export class MemoryQueue implements IngestQueue {
  readonly jobs: IngestDocumentJob[] = [];
  failNext = false;

  enqueueIngest(job: IngestDocumentJob) {
    if (this.failNext) {
      this.failNext = false;
      return Promise.reject(new Error('queue unavailable'));
    }
    this.jobs.push(job);
    return Promise.resolve();
  }
}

/** Reads a fixture from the core package (shared test documents). */
export async function coreFixture(name: string): Promise<Buffer> {
  return readFile(
    fileURLToPath(new URL(`../../../packages/core/test/fixtures/${name}`, import.meta.url)),
  );
}

/** Builds a multipart/form-data body with one file field. */
export function multipartFile(
  filename: string,
  contentType: string,
  body: Uint8Array,
  field = 'file',
): { payload: Buffer; headers: Record<string, string> } {
  const boundary = `----finsmartdoc${Math.random().toString(16).slice(2)}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${filename}"\r\n` +
      `Content-Type: ${contentType}\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    payload: Buffer.concat([head, Buffer.from(body), tail]),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

// ---------------------------------------------------------------------------
// auth helpers
// ---------------------------------------------------------------------------

export const TEST_ORIGIN = 'http://localhost:3000';

export const testAuthConfig: AuthConfig = {
  sessionIdleMs: 12 * 3_600_000,
  sessionAbsoluteMs: 7 * 24 * 3_600_000,
  cookieSecure: true,
  allowedOrigins: [TEST_ORIGIN],
  lockoutThreshold: 5,
  lockoutMs: 15 * 60_000,
  signupEnabled: true,
  keys: deriveAuthKeys(randomBytes(32)),
};

/** High enough that ordinary tests never trip them; auth tests override. */
export const testRateLimits: RateLimits = {
  global: { max: 10_000, timeWindow: 60_000 },
  login: { max: 10_000, timeWindow: 60_000 },
  signup: { max: 10_000, timeWindow: 60_000 },
  guest: { max: 10_000, timeWindow: 60_000 },
  query: { max: 10_000, timeWindow: 60_000 },
};

/** Generous by default; quota tests override single fields. */
export const testDemoLimits: DemoLimits = {
  guest: {
    enabled: true,
    ttlMs: 24 * 3_600_000,
    maxActive: 1000,
    cloudPerDay: 5,
    maxDocuments: 3,
    maxUploadBytes: 5 * 1024 * 1024,
    uploadsPerDay: 1000,
  },
  member: {
    cloudPerDay: 1000,
    maxDocuments: 1000,
    maxUploadBytes: 50 * 1024 * 1024,
    uploadsPerDay: 1000,
  },
  cloud: {
    perIpPerDay: 1000,
    perUserPerMinute: 1000,
    globalPerDay: 1000,
    globalTokensPerDay: 100_000_000,
    maxTopK: 6,
  },
};

export interface TestUser {
  id: string;
  /** Session cookie plus an allowed Origin, as a browser on the web app would send. */
  headers: Record<string, string>;
  inject: (opts: InjectOptions) => Promise<LightMyRequestResponse>;
}

/**
 * Creates a user row and a real session directly (no password hashing, so it is fast).
 * Requests go through the same cookie guard as production.
 */
export async function createTestUser(
  app: FastifyInstance,
  db: Db,
  name: string,
  config: AuthConfig = testAuthConfig,
): Promise<TestUser> {
  const [user] = await db
    .insert(users)
    .values({
      email: `${name}@example.test`,
      emailNormalized: `${name}@example.test`,
      displayName: name,
    })
    .returning({ id: users.id });
  if (!user) throw new Error('user insert failed');
  const { token } = await createSession({ db, config, now: () => new Date() }, user.id, {
    ip: null,
    userAgent: null,
  });
  const headers = { cookie: `${sessionCookieName(config)}=${token}`, origin: TEST_ORIGIN };
  return {
    id: user.id,
    headers,
    inject: (opts) => app.inject({ ...opts, headers: { ...headers, ...(opts.headers ?? {}) } }),
  };
}
