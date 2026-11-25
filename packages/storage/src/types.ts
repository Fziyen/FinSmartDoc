export interface S3StorageConfig {
  provider?: 's3';
  endpoint?: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Needed for RustFS/MinIO-style servers; false for AWS S3. */
  forcePathStyle: boolean;
}

export interface VercelBlobStorageConfig {
  provider: 'vercel-blob';
  /** The store's read-write token (BLOB_READ_WRITE_TOKEN). */
  token: string;
}

export type StorageConfig = S3StorageConfig | VercelBlobStorageConfig;

export interface UploadTokenOptions {
  contentType: string;
  maxBytes: number;
  /** When the token stops working. */
  validUntil: Date;
}

export interface ObjectStorage {
  readonly bucket: string;
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  /** The object as a stream, for large responses; throws ObjectNotFoundError if missing. */
  openStream?(key: string): Promise<ReadableStream<Uint8Array>>;
  delete(key: string): Promise<void>;
  /** Resolves when the bucket is reachable; throws otherwise. Used by /health. */
  ping(): Promise<void>;
  /** Creates the bucket if it does not exist (dev/test convenience). */
  ensureBucket(): Promise<void>;
  /**
   * Only for stores the browser can upload to directly (Vercel Blob): a short-lived
   * token that lets the browser write exactly this key, of this type, up to this size.
   */
  createUploadToken?(key: string, options: UploadTokenOptions): Promise<string>;
}

export class ObjectNotFoundError extends Error {
  constructor(readonly key: string) {
    super(`Object not found: ${key}`);
    this.name = 'ObjectNotFoundError';
  }
}
