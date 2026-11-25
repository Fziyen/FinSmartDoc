import { createS3Storage } from './s3.js';
import type { ObjectStorage, StorageConfig } from './types.js';
import { createVercelBlobStorage } from './vercel-blob.js';

export * from './env.js';
export * from './types.js';
export { createS3Storage } from './s3.js';
export { createVercelBlobStorage, type VercelBlobApi } from './vercel-blob.js';

/** S3-compatible storage (RustFS, AWS) or a private Vercel Blob store. */
export function createStorage(config: StorageConfig): ObjectStorage {
  return config.provider === 'vercel-blob'
    ? createVercelBlobStorage(config)
    : createS3Storage(config);
}

/** Object key layout: documents/<ownerId>/<documentId>/<sanitized filename>. */
export function documentObjectKey(ownerId: string, documentId: string, filename: string): string {
  const safeName = filename
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}._-]+/gu, '_')
    .slice(0, 200);
  return `documents/${encodeURIComponent(ownerId)}/${documentId}/${safeName}`;
}
