import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FakeEmbeddingProvider } from '@finsmartdoc/core';
import { describe, expect, it } from 'vitest';
import {
  CachedEmbeddingProvider,
  EmbeddingCacheMissError,
} from '../src/harness/cached-embedder.js';

const DIMS = 16;

async function setup() {
  const cacheDir = await mkdtemp(join(tmpdir(), 'emb-cache-'));
  const inner = new FakeEmbeddingProvider({ dimensions: DIMS, model: 'test-model' });
  const open = (mode: 'read-only' | 'read-write') =>
    CachedEmbeddingProvider.open({ model: 'test-model', dimensions: DIMS, inner, mode, cacheDir });
  return { cacheDir, inner, open };
}

describe('CachedEmbeddingProvider', () => {
  it('embeds misses once, then serves hits without calling the inner provider', async () => {
    const { inner, open } = await setup();
    const cache = await open('read-write');
    const first = await cache.embedDocuments(['lasku', 'sopimus', 'lasku']);
    expect(cache.stats).toEqual({ hits: 0, misses: 2, embedded: 2 });
    expect(inner.calls).toEqual([{ kind: 'documents', count: 2 }]);
    expect(first.vectors[0]).toEqual(first.vectors[2]);

    const second = await cache.embedDocuments(['sopimus']);
    expect(cache.stats.hits).toBe(1);
    expect(second.usage.tokens).toBe(0);
    expect(inner.calls).toHaveLength(1);
  });

  it('keeps document and query embeddings apart', async () => {
    const { inner, open } = await setup();
    const cache = await open('read-write');
    await cache.embedDocuments(['eräpäivä']);
    await cache.embedQuery('eräpäivä');
    expect(inner.calls.map((c) => c.kind)).toEqual(['documents', 'query']);
    expect(cache.size).toBe(2);
  });

  it('round-trips through the file (float32) and writes deterministic bytes', async () => {
    const { inner, open } = await setup();
    const cache = await open('read-write');
    const { vectors } = await cache.embedDocuments(['b', 'a', 'c']);
    expect(await cache.save()).toBe(true);
    expect(await cache.save()).toBe(false); // nothing changed
    const bytes1 = await readFile(cache.path);

    const reopened = await open('read-only');
    expect(reopened.size).toBe(3);
    const again = await reopened.embedDocuments(['b', 'a', 'c']);
    again.vectors.forEach((v, i) => {
      v.forEach((x, d) => {
        expect(x).toBeCloseTo(vectors[i]?.[d] ?? Number.NaN, 6);
      });
    });

    // Same entries inserted in a different order produce the same file.
    const other = await CachedEmbeddingProvider.open({
      model: 'test-model',
      dimensions: DIMS,
      inner,
      mode: 'read-write',
      cacheDir: await mkdtemp(join(tmpdir(), 'emb-cache-')),
    });
    await other.embedDocuments(['c', 'b', 'a']);
    await other.save();
    expect((await readFile(other.path)).equals(bytes1)).toBe(true);
  });

  it('throws a clear error on a miss in read-only mode', async () => {
    const { open } = await setup();
    const cache = await open('read-only');
    await expect(cache.embedQuery('uncached')).rejects.toBeInstanceOf(EmbeddingCacheMissError);
    await expect(cache.embedQuery('uncached')).rejects.toThrow(/pnpm eval:embed/);
  });

  it('rejects a cache file written for a different model', async () => {
    const { cacheDir, open } = await setup();
    const cache = await open('read-write');
    await cache.embedDocuments(['x']);
    await cache.save();
    const { renameSync } = await import('node:fs');
    renameSync(cache.path, CachedEmbeddingProvider.cachePath('other-model', DIMS, cacheDir));
    await expect(
      CachedEmbeddingProvider.open({
        model: 'other-model',
        dimensions: DIMS,
        mode: 'read-only',
        cacheDir,
      }),
    ).rejects.toThrow(/cache is for test-model/);
  });
});
