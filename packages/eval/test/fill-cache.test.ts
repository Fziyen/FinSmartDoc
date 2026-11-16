import { describe, expect, it } from 'vitest';
import { estimateTokens, tokenBudgetBatches } from '../src/harness/fill-cache.js';

describe('tokenBudgetBatches', () => {
  it('keeps every batch under the token budget and preserves order', () => {
    const texts = Array.from({ length: 10 }, (_, i) => `${i}`.padEnd(300, 'x')); // 100 tokens each
    const batches = tokenBudgetBatches(texts, 350);
    expect(batches.map((b) => b.length)).toEqual([3, 3, 3, 1]);
    expect(batches.flat()).toEqual(texts);
    for (const b of batches) {
      expect(b.reduce((n, t) => n + estimateTokens(t), 0)).toBeLessThanOrEqual(350);
    }
  });

  it('caps the number of items per request', () => {
    expect(tokenBudgetBatches(['a', 'b', 'c', 'd', 'e'], 1_000, 2).map((b) => b.length)).toEqual([
      2, 2, 1,
    ]);
  });

  it('sends an oversized text on its own instead of dropping it', () => {
    expect(tokenBudgetBatches(['x'.repeat(3000), 'y'], 100)).toEqual([['x'.repeat(3000)], ['y']]);
  });
});
