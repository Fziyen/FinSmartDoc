import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ObjectNotFoundError, type ObjectStorage } from '@finsmartdoc/storage';
import type { IngestDocumentJob } from '@finsmartdoc/core';
import type { IngestQueue } from '../src/queue.js';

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
