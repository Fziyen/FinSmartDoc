/* eslint-disable @typescript-eslint/require-await -- the fake mirrors the async SDK's signatures */
import { BlobNotFoundError, type PutBlobResult } from '@vercel/blob';
import { describe, expect, it } from 'vitest';
import {
  ObjectNotFoundError,
  createVercelBlobStorage,
  missingStorageEnv,
  storageEnvSchema,
  toStorageConfig,
  type VercelBlobApi,
} from '../src/index.js';

/** An in-memory stand-in for the @vercel/blob SDK that records what it was asked. */
function fakeBlobApi() {
  const blobs = new Map<string, { body: Uint8Array; contentType: string }>();
  const calls: { op: string; options: unknown }[] = [];
  const result = (pathname: string) =>
    ({ pathname, url: `https://x.private.blob.vercel-storage.com/${pathname}` }) as PutBlobResult;

  const api = {
    put: (async (pathname: string, body: unknown, options: { contentType?: string }) => {
      calls.push({ op: 'put', options });
      const bytes = new Uint8Array(body as Buffer);
      blobs.set(pathname, { body: bytes, contentType: options.contentType ?? '' });
      return result(pathname);
    }) as unknown as VercelBlobApi['put'],
    get: (async (pathname: string, options: unknown) => {
      calls.push({ op: 'get', options });
      const blob = blobs.get(pathname);
      if (!blob) return null;
      return {
        statusCode: 200,
        stream: new Response(blob.body).body,
        headers: new Headers(),
        blob: { contentType: blob.contentType, size: blob.body.byteLength },
      };
    }) as unknown as VercelBlobApi['get'],
    del: (async (pathname: string, options: unknown) => {
      calls.push({ op: 'del', options });
      blobs.delete(pathname);
    }) as unknown as VercelBlobApi['del'],
    head: (async (pathname: string, options: unknown) => {
      calls.push({ op: 'head', options });
      if (!blobs.has(pathname)) throw new BlobNotFoundError();
      return result(pathname);
    }) as unknown as VercelBlobApi['head'],
    generateClientToken: (async (options: unknown) => {
      calls.push({ op: 'token', options });
      return 'client-token';
    }) as unknown as VercelBlobApi['generateClientToken'],
  } satisfies VercelBlobApi;
  return { api, blobs, calls };
}

describe('Vercel Blob storage', () => {
  it('round-trips bytes as private blobs with the configured token', async () => {
    const { api, calls } = fakeBlobApi();
    const storage = createVercelBlobStorage({ provider: 'vercel-blob', token: 'rw' }, api);
    await storage.put('docs/a.txt', new TextEncoder().encode('Hyvää päivää'), 'text/plain');
    expect(new TextDecoder().decode(await storage.get('docs/a.txt'))).toBe('Hyvää päivää');
    expect(calls[0]?.options).toMatchObject({
      access: 'private',
      token: 'rw',
      allowOverwrite: true,
      addRandomSuffix: false,
    });
    expect(calls[1]?.options).toMatchObject({ access: 'private', token: 'rw' });
  });

  it('streams blobs', async () => {
    const { api } = fakeBlobApi();
    const storage = createVercelBlobStorage({ provider: 'vercel-blob', token: 'rw' }, api);
    await storage.put('s', new TextEncoder().encode('virta'), 'text/plain');
    expect(await new Response(await storage.openStream?.('s')).text()).toBe('virta');
    await expect(storage.openStream?.('missing')).rejects.toBeInstanceOf(ObjectNotFoundError);
  });

  it('copies only the view when given a subarray', async () => {
    const { api } = fakeBlobApi();
    const storage = createVercelBlobStorage({ provider: 'vercel-blob', token: 'rw' }, api);
    const whole = new Uint8Array([9, 9, 1, 2, 3, 9]);
    await storage.put('k', whole.subarray(2, 5), 'application/octet-stream');
    expect([...(await storage.get('k'))]).toEqual([1, 2, 3]);
  });

  it('throws ObjectNotFoundError for missing keys and deletes quietly', async () => {
    const { api } = fakeBlobApi();
    const storage = createVercelBlobStorage({ provider: 'vercel-blob', token: 'rw' }, api);
    await expect(storage.get('missing')).rejects.toBeInstanceOf(ObjectNotFoundError);
    await storage.put('b', new Uint8Array([1]), 'application/octet-stream');
    await storage.delete('b');
    await storage.delete('b');
    await expect(storage.get('b')).rejects.toBeInstanceOf(ObjectNotFoundError);
  });

  it('ping treats "not found" as a reachable store', async () => {
    const { api } = fakeBlobApi();
    const storage = createVercelBlobStorage({ provider: 'vercel-blob', token: 'rw' }, api);
    await expect(storage.ping()).resolves.toBeUndefined();
  });

  it('issues upload tokens bound to one key, type and size', async () => {
    const { api, calls } = fakeBlobApi();
    const storage = createVercelBlobStorage({ provider: 'vercel-blob', token: 'rw' }, api);
    const until = new Date('2026-11-25T12:00:00Z');
    const token = await storage.createUploadToken?.('documents/u/d/a.pdf', {
      contentType: 'application/pdf',
      maxBytes: 1000,
      validUntil: until,
    });
    expect(token).toBe('client-token');
    expect(calls[0]?.options).toEqual({
      token: 'rw',
      pathname: 'documents/u/d/a.pdf',
      allowedContentTypes: ['application/pdf'],
      maximumSizeInBytes: 1000,
      validUntil: until.getTime(),
      addRandomSuffix: false,
      allowOverwrite: false,
    });
  });
});

describe('storage env', () => {
  it('defaults to S3 and requires its credentials', () => {
    const env = storageEnvSchema.parse({});
    expect(env.STORAGE_PROVIDER).toBe('s3');
    expect(missingStorageEnv(env)).toEqual(['S3_BUCKET', 'S3_ACCESS_KEY', 'S3_SECRET_KEY']);
    expect(() => toStorageConfig(env)).toThrow(/S3_BUCKET/);
  });

  it('needs only the Blob token for vercel-blob', () => {
    const env = storageEnvSchema.parse({
      STORAGE_PROVIDER: 'vercel-blob',
      BLOB_READ_WRITE_TOKEN: 'rw',
    });
    expect(toStorageConfig(env)).toEqual({ provider: 'vercel-blob', token: 'rw' });
    expect(() =>
      toStorageConfig(storageEnvSchema.parse({ STORAGE_PROVIDER: 'vercel-blob' })),
    ).toThrow(/BLOB_READ_WRITE_TOKEN/);
  });
});
