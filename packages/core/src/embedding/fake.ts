import type { EmbeddingProvider, EmbeddingResult } from './provider.js';

/**
 * Deterministic, offline embedding provider for tests and key-less local dev.
 *
 * Hashed bag of words: each word adds weight to a few hashed dimensions, and so
 * does its 5-letter prefix, a crude stem that makes Finnish inflections such as
 * "lasku" and "laskun" similar. Texts that share words get a high cosine
 * similarity. It has no real semantics, so it can't do cross-language matching.
 */
export class FakeEmbeddingProvider implements EmbeddingProvider {
  readonly model: string;
  readonly dimensions: number;
  /** Every call, for assertions in tests. */
  readonly calls: { kind: 'documents' | 'query'; count: number }[] = [];

  constructor(options: { dimensions: number; model?: string }) {
    this.dimensions = options.dimensions;
    this.model = options.model ?? 'fake-hash-v1';
  }

  embedDocuments(texts: readonly string[]): Promise<EmbeddingResult> {
    this.calls.push({ kind: 'documents', count: texts.length });
    return Promise.resolve({
      vectors: texts.map((t) => this.vector(t)),
      usage: { tokens: texts.reduce((n, t) => n + tokenize(t).length, 0) },
    });
  }

  embedQuery(text: string): Promise<EmbeddingResult> {
    this.calls.push({ kind: 'query', count: 1 });
    return Promise.resolve({
      vectors: [this.vector(text)],
      usage: { tokens: tokenize(text).length },
    });
  }

  vector(text: string): number[] {
    const v = new Array<number>(this.dimensions).fill(0);
    for (const word of tokenize(text)) {
      add(v, `w:${word}`, 1);
      if (word.length > 5) add(v, `p:${word.slice(0, 5)}`, 0.7);
    }
    const norm = Math.hypot(...v);
    if (norm === 0) {
      v[0] = 1; // empty text: arbitrary unit vector, keeps cosine distance defined
      return v;
    }
    return v.map((x) => x / norm);
  }
}

function tokenize(text: string): string[] {
  return (
    text
      .toLowerCase()
      .normalize('NFC')
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

function add(v: number[], feature: string, weight: number): void {
  const h = fnv1a(feature);
  const index = h % v.length;
  const sign = (h >>> 31) & 1 ? -1 : 1;
  v[index] = (v[index] ?? 0) + sign * weight;
}

function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
