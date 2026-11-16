/** Small, dependency-free statistics helpers. Deterministic: bootstrap uses a seeded RNG. */

export function mean(values: readonly number[]): number {
  if (values.length === 0) return Number.NaN;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/** Linear-interpolated percentile, p in [0, 100]. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  const a = sorted[lo] ?? Number.NaN;
  const b = sorted[hi] ?? Number.NaN;
  return a + (b - a) * (rank - lo);
}

/** mulberry32: tiny seeded PRNG, good enough for resampling. */
export function seededRandom(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export interface ConfidenceInterval {
  mean: number;
  low: number;
  high: number;
  n: number;
}

/**
 * Percentile bootstrap 95% CI of the mean. Resamples items (questions) with
 * replacement. For the paired difference of two runs, pass per-question differences.
 */
export function bootstrapCI(
  values: readonly number[],
  options: { iterations?: number; seed?: number; level?: number } = {},
): ConfidenceInterval {
  const { iterations = 2000, seed = 42, level = 0.95 } = options;
  const n = values.length;
  if (n === 0) return { mean: Number.NaN, low: Number.NaN, high: Number.NaN, n: 0 };
  const rand = seededRandom(seed);
  const means: number[] = [];
  for (let i = 0; i < iterations; i++) {
    let sum = 0;
    for (let j = 0; j < n; j++) sum += values[Math.floor(rand() * n)] ?? 0;
    means.push(sum / n);
  }
  const alpha = (1 - level) / 2;
  return {
    mean: mean(values),
    low: percentile(means, alpha * 100),
    high: percentile(means, (1 - alpha) * 100),
    n,
  };
}
