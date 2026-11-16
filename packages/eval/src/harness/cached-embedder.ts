import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EmbeddingProvider, EmbeddingResult } from '@finsmartdoc/core';

export const DEFAULT_CACHE_DIR = fileURLToPath(new URL('../../cache/', import.meta.url));

const MAGIC = Buffer.from('FSDEMB01');
const KEY_BYTES = 32;

type InputType = 'document' | 'query';

export class EmbeddingCacheMissError extends Error {
  constructor(
    readonly misses: number,
    readonly cachePath: string,
  ) {
    super(
      `${misses} embedding(s) missing from ${cachePath}. Run \`pnpm eval:embed\` with VOYAGE_API_KEY set and commit the cache.`,
    );
    this.name = 'EmbeddingCacheMissError';
  }
}

export interface CachedEmbedderOptions {
  model: string;
  dimensions: number;
  /** Provider used for misses. Required in read-write mode. */
  inner?: EmbeddingProvider;
  /** read-only (CI): a miss throws. read-write (local): misses are embedded and stored. */
  mode: 'read-only' | 'read-write';
  cacheDir?: string;
}

/**
 * Wraps an EmbeddingProvider with a content-addressed, file-backed cache, keyed by
 * (model, dimensions, input type, sha256(text)). The file is committed so the
 * retrieval suite runs offline, for free and deterministically with real vectors.
 *
 * File format: "FSDEMB01" | uint32 header length | JSON header | entries sorted by key,
 * each 32-byte sha256 key + dimensions × float32 (little-endian).
 */
export class CachedEmbeddingProvider implements EmbeddingProvider {
  readonly model: string;
  readonly dimensions: number;
  readonly path: string;
  readonly stats = { hits: 0, misses: 0, embedded: 0 };
  readonly #inner: EmbeddingProvider | undefined;
  readonly #mode: 'read-only' | 'read-write';
  readonly #entries = new Map<string, Float32Array>();
  #dirty = false;

  private constructor(options: CachedEmbedderOptions, path: string) {
    this.model = options.model;
    this.dimensions = options.dimensions;
    this.path = path;
    this.#inner = options.inner;
    this.#mode = options.mode;
  }

  static cachePath(model: string, dimensions: number, cacheDir = DEFAULT_CACHE_DIR): string {
    const safe = model.replace(/[^a-zA-Z0-9._-]/g, '_');
    return join(cacheDir, `embeddings-${safe}-${dimensions}.bin`);
  }

  static async open(options: CachedEmbedderOptions): Promise<CachedEmbeddingProvider> {
    if (options.mode === 'read-write' && !options.inner) {
      throw new Error('read-write mode needs an inner provider for cache misses');
    }
    if (
      options.inner &&
      (options.inner.model !== options.model || options.inner.dimensions !== options.dimensions)
    ) {
      throw new Error('inner provider model/dimensions do not match the cache');
    }
    const path = CachedEmbeddingProvider.cachePath(
      options.model,
      options.dimensions,
      options.cacheDir,
    );
    const cache = new CachedEmbeddingProvider(options, path);
    await cache.#load();
    return cache;
  }

  get size(): number {
    return this.#entries.size;
  }

  embedDocuments(texts: readonly string[]): Promise<EmbeddingResult> {
    return this.#embed(texts, 'document');
  }

  embedQuery(text: string): Promise<EmbeddingResult> {
    return this.#embed([text], 'query');
  }

  /** Writes the cache if it changed. Entries are sorted, so the file is deterministic. */
  async save(): Promise<boolean> {
    if (!this.#dirty) return false;
    const keys = [...this.#entries.keys()].sort();
    const header = Buffer.from(
      JSON.stringify({ model: this.model, dimensions: this.dimensions, count: keys.length }),
    );
    const lengthBuf = Buffer.alloc(4);
    lengthBuf.writeUInt32LE(header.length);
    const body = Buffer.alloc(keys.length * (KEY_BYTES + this.dimensions * 4));
    let offset = 0;
    for (const key of keys) {
      Buffer.from(key, 'hex').copy(body, offset);
      offset += KEY_BYTES;
      const vector = this.#entries.get(key) as Float32Array;
      for (const x of vector) {
        body.writeFloatLE(x, offset);
        offset += 4;
      }
    }
    await mkdir(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    await writeFile(tmp, Buffer.concat([MAGIC, lengthBuf, header, body]));
    await rename(tmp, this.path);
    this.#dirty = false;
    return true;
  }

  async #embed(texts: readonly string[], inputType: InputType): Promise<EmbeddingResult> {
    const keys = texts.map((t) => keyFor(inputType, t));
    // One index per distinct missing key: duplicates in a batch are embedded once.
    const firstIndexByKey = new Map<string, number>();
    keys.forEach((k, i) => {
      if (!this.#entries.has(k) && !firstIndexByKey.has(k)) firstIndexByKey.set(k, i);
    });
    const missing = [...firstIndexByKey.values()];
    this.stats.hits += keys.filter((k) => this.#entries.has(k)).length;
    this.stats.misses += missing.length;

    let tokens = 0;
    if (missing.length > 0) {
      if (this.#mode === 'read-only' || !this.#inner) {
        throw new EmbeddingCacheMissError(missing.length, this.path);
      }
      const missTexts = missing.map((i) => texts[i] as string);
      const result =
        inputType === 'query'
          ? await this.#embedQueries(missTexts)
          : await this.#inner.embedDocuments(missTexts);
      tokens = result.usage.tokens;
      missing.forEach((i, j) => {
        const vector = result.vectors[j];
        if (vector?.length !== this.dimensions)
          throw new Error('inner provider returned a bad vector');
        this.#entries.set(keys[i] as string, Float32Array.from(vector));
      });
      this.stats.embedded += missing.length;
      this.#dirty = true;
    }

    const vectors = keys.map((k) => Array.from(this.#entries.get(k) as Float32Array));
    return { vectors, usage: { tokens } };
  }

  /** Embeds many queries at once (misses go to the inner provider in batched requests). */
  embedQueries(texts: readonly string[]): Promise<EmbeddingResult> {
    return this.#embed(texts, 'query');
  }

  async #embedQueries(texts: string[]): Promise<EmbeddingResult> {
    const inner = this.#inner as EmbeddingProvider & {
      embedQueries?: (t: readonly string[]) => Promise<EmbeddingResult>;
    };
    // Prefer a batched query endpoint when the provider has one (Voyage does).
    if (typeof inner.embedQueries === 'function') return inner.embedQueries(texts);
    const vectors: number[][] = [];
    let tokens = 0;
    for (const text of texts) {
      const r = await inner.embedQuery(text);
      vectors.push(...r.vectors);
      tokens += r.usage.tokens;
    }
    return { vectors, usage: { tokens } };
  }

  async #load(): Promise<void> {
    let buf: Buffer;
    try {
      buf = await readFile(this.path);
    } catch {
      return; // no cache yet
    }
    if (!buf.subarray(0, MAGIC.length).equals(MAGIC))
      throw new Error(`${this.path}: not an embedding cache`);
    const headerLength = buf.readUInt32LE(MAGIC.length);
    const headerStart = MAGIC.length + 4;
    const header = JSON.parse(
      buf.subarray(headerStart, headerStart + headerLength).toString('utf8'),
    ) as {
      model: string;
      dimensions: number;
      count: number;
    };
    if (header.model !== this.model || header.dimensions !== this.dimensions) {
      throw new Error(`${this.path}: cache is for ${header.model}/${header.dimensions}`);
    }
    let offset = headerStart + headerLength;
    const entryBytes = KEY_BYTES + this.dimensions * 4;
    if (buf.length - offset !== header.count * entryBytes)
      throw new Error(`${this.path}: truncated cache`);
    for (let i = 0; i < header.count; i++) {
      const key = buf.subarray(offset, offset + KEY_BYTES).toString('hex');
      offset += KEY_BYTES;
      const vector = new Float32Array(this.dimensions);
      for (let d = 0; d < this.dimensions; d++) {
        vector[d] = buf.readFloatLE(offset);
        offset += 4;
      }
      this.#entries.set(key, vector);
    }
  }
}

function keyFor(inputType: InputType, text: string): string {
  return createHash('sha256').update(`${inputType}\u0000${text}`).digest('hex');
}
