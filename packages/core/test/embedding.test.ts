import { describe, expect, it } from 'vitest';
import { FakeEmbeddingProvider } from '../src/embedding/fake.js';
import { batches } from '../src/embedding/provider.js';

const cosine = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * (b[i] ?? 0), 0);

describe('FakeEmbeddingProvider', () => {
  const fake = new FakeEmbeddingProvider({ dimensions: 1024 });

  it('returns unit vectors of the configured size, deterministically', async () => {
    const a = await fake.embedDocuments(['Laskun eräpäivä on 30 päivää.']);
    const b = await fake.embedDocuments(['Laskun eräpäivä on 30 päivää.']);
    const v = a.vectors[0] ?? [];
    expect(v).toHaveLength(1024);
    expect(Math.hypot(...v)).toBeCloseTo(1, 6);
    expect(b.vectors[0]).toEqual(v);
  });

  it('scores texts that share (stemmed) words higher than unrelated ones', async () => {
    const { vectors } = await fake.embedDocuments([
      'Laskun eräpäivä ja maksuehdot',
      'The service level agreement guarantees availability',
    ]);
    const {
      vectors: [q = []],
    } = await fake.embedQuery('Milloin lasku erääntyy, mitkä ovat maksuehdot?');
    expect(cosine(q, vectors[0] ?? [])).toBeGreaterThan(cosine(q, vectors[1] ?? []));
  });
});

describe('batches', () => {
  it('splits into fixed-size batches', () => {
    expect(batches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(batches([], 3)).toEqual([]);
    expect(() => batches([1], 0)).toThrow(RangeError);
  });
});
