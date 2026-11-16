import { describe, expect, it } from 'vitest';
import {
  gradeChunkForSpan,
  hitAt1,
  mrrAtK,
  ndcgAtK,
  recallAtK,
  type Grade,
  type QuestionRelevance,
} from '../src/metrics/ranking.js';
import { bootstrapCI, mean, percentile } from '../src/metrics/stats.js';

const rel = (...spans: Record<string, Grade>[]): QuestionRelevance => ({
  spans: spans.map((s) => new Map(Object.entries(s))),
});

describe('gradeChunkForSpan', () => {
  const span = { charStart: 100, charEnd: 200 };
  it('gives 2 when the chunk contains the whole span', () => {
    expect(gradeChunkForSpan({ charStart: 50, charEnd: 250 }, span)).toBe(2);
    expect(gradeChunkForSpan({ charStart: 100, charEnd: 200 }, span)).toBe(2);
  });
  it('gives 1 for at least 30% coverage, 0 below or without overlap', () => {
    expect(gradeChunkForSpan({ charStart: 170, charEnd: 400 }, span)).toBe(1); // 30%
    expect(gradeChunkForSpan({ charStart: 171, charEnd: 400 }, span)).toBe(0); // 29%
    expect(gradeChunkForSpan({ charStart: 0, charEnd: 100 }, span)).toBe(0); // touching
  });
});

describe('ranking metrics', () => {
  // Span 1 is fully in c2 and partly in c5; span 2 is fully in c9.
  const q = rel({ c2: 2, c5: 1 }, { c9: 2 });

  it('recall@k counts covered spans', () => {
    expect(recallAtK(['c1', 'c2', 'c3'], q, 3)).toBe(0.5);
    expect(recallAtK(['c5', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'c9'], q, 10)).toBe(1);
    expect(recallAtK(['c5', 'x', 'x', 'x', 'x', 'c9'], q, 5)).toBe(0.5);
  });

  it('MRR uses the first relevant chunk, partial matches included', () => {
    expect(mrrAtK(['x', 'c5', 'c2'], q, 10)).toBe(0.5);
    expect(mrrAtK(['x', 'y'], q, 10)).toBe(0);
    expect(mrrAtK(['x', 'y', 'c2'], q, 2)).toBe(0);
  });

  it('hit@1', () => {
    expect(hitAt1(['c9'], q)).toBe(1);
    expect(hitAt1(['x', 'c9'], q)).toBe(0);
    expect(hitAt1([], q)).toBe(0);
  });

  it('nDCG is 1 for the ideal order and lower for worse orders', () => {
    expect(ndcgAtK(['c2', 'c9', 'c5'], q, 10)).toBeCloseTo(1, 10);
    const swapped = ndcgAtK(['c5', 'c2', 'c9'], q, 10);
    expect(swapped).toBeLessThan(1);
    expect(swapped).toBeGreaterThan(ndcgAtK(['x', 'x', 'c5'], q, 10));
    expect(ndcgAtK(['x', 'y'], q, 10)).toBe(0);
  });

  it('nDCG penalises retrieving only a partial match when a full match exists', () => {
    expect(ndcgAtK(['c5'], rel({ c2: 2, c5: 1 }), 10)).toBeLessThan(0.5);
  });

  it('refuses to score questions without relevant chunks', () => {
    expect(() => ndcgAtK(['a'], rel({}), 10)).toThrow(/undefined/);
    expect(() => recallAtK(['a'], { spans: [] }, 10)).toThrow(/undefined/);
  });
});

describe('stats', () => {
  it('mean and percentiles', () => {
    expect(mean([1, 2, 3, 4])).toBe(2.5);
    expect(percentile([10, 20, 30, 40, 50], 50)).toBe(30);
    expect(percentile([10, 20], 95)).toBeCloseTo(19.5);
  });

  it('bootstrap CI contains the mean, is deterministic and narrows with more data', () => {
    const small = [1, 0, 1, 1, 0, 1, 0, 1, 1, 1];
    const a = bootstrapCI(small);
    const b = bootstrapCI(small);
    expect(a).toEqual(b);
    expect(a.low).toBeLessThanOrEqual(a.mean);
    expect(a.high).toBeGreaterThanOrEqual(a.mean);
    const big = bootstrapCI(Array.from({ length: 10 }, () => small).flat());
    expect(big.high - big.low).toBeLessThan(a.high - a.low);
  });

  it('a constant metric has a zero-width interval', () => {
    expect(bootstrapCI([1, 1, 1])).toMatchObject({ mean: 1, low: 1, high: 1 });
  });
});
