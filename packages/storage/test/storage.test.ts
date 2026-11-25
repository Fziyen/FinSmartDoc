import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ObjectNotFoundError,
  createStorage,
  documentObjectKey,
  type ObjectStorage,
} from '../src/index.js';

const ACCESS_KEY = 'test-access';
const SECRET_KEY = 'test-secret-key';

let container: StartedTestContainer;
let storage: ObjectStorage;

beforeAll(async () => {
  // Same image as docker-compose.yml.
  container = await new GenericContainer('rustfs/rustfs:1.0.6')
    .withCommand(['/data'])
    .withEnvironment({ RUSTFS_ACCESS_KEY: ACCESS_KEY, RUSTFS_SECRET_KEY: SECRET_KEY })
    .withExposedPorts(9000)
    .withWaitStrategy(Wait.forHttp('/health', 9000).forStatusCode(200))
    .start();

  storage = createStorage({
    endpoint: `http://${container.getHost()}:${container.getMappedPort(9000)}`,
    region: 'us-east-1',
    bucket: 'test-bucket',
    accessKeyId: ACCESS_KEY,
    secretAccessKey: SECRET_KEY,
    forcePathStyle: true,
  });
  await storage.ensureBucket();
});

afterAll(async () => {
  await container.stop();
});

describe('S3 storage', () => {
  it('round-trips bytes', async () => {
    const body = new TextEncoder().encode('Hyvää päivää – äöå');
    await storage.put('docs/a.txt', body, 'text/plain; charset=utf-8');
    const got = await storage.get('docs/a.txt');
    expect(new TextDecoder().decode(got)).toBe('Hyvää päivää – äöå');
  });

  it('streams objects', async () => {
    await storage.put('docs/s.txt', new TextEncoder().encode('virta'), 'text/plain');
    const stream = await storage.openStream?.('docs/s.txt');
    expect(await new Response(stream).text()).toBe('virta');
    await expect(storage.openStream?.('missing/key')).rejects.toBeInstanceOf(ObjectNotFoundError);
  });

  it('throws ObjectNotFoundError for missing keys', async () => {
    await expect(storage.get('missing/key')).rejects.toBeInstanceOf(ObjectNotFoundError);
  });

  it('deletes objects', async () => {
    await storage.put('docs/b.txt', new Uint8Array([1, 2, 3]), 'application/octet-stream');
    await storage.delete('docs/b.txt');
    await expect(storage.get('docs/b.txt')).rejects.toBeInstanceOf(ObjectNotFoundError);
  });

  it('ensureBucket is idempotent and ping succeeds', async () => {
    await storage.ensureBucket();
    await expect(storage.ping()).resolves.toBeUndefined();
  });
});

describe('documentObjectKey', () => {
  it('keeps Finnish letters and replaces unsafe characters', () => {
    expect(documentObjectKey('dev-user', 'doc-1', 'Sopimus ä/ö #1.pdf')).toBe(
      'documents/dev-user/doc-1/Sopimus_ä_ö_1.pdf',
    );
  });
});
