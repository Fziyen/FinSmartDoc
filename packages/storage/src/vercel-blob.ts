import { BlobNotFoundError, del, get, head, put } from '@vercel/blob';
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';
import { ObjectNotFoundError, type ObjectStorage, type VercelBlobStorageConfig } from './types.js';

/** The parts of the @vercel/blob SDK this adapter uses; tests pass an in-memory fake. */
export interface VercelBlobApi {
  put: typeof put;
  get: typeof get;
  del: typeof del;
  head: typeof head;
  generateClientToken: typeof generateClientTokenFromReadWriteToken;
}

const sdk: VercelBlobApi = {
  put,
  get,
  del,
  head,
  generateClientToken: generateClientTokenFromReadWriteToken,
};

/** Key probed by ping(): it never exists, so "not found" proves the store answered. */
const PING_KEY = 'health/ping';

/**
 * get() pastes the pathname into a URL unescaped, while put() stores it exactly as given.
 * A key with a percent sign (documents/system%3Ademo/…) would be decoded on the way and
 * not found, so reads need each segment escaped.
 */
function readPath(key: string): string {
  return key.split('/').map(encodeURIComponent).join('/');
}

/**
 * A private Vercel Blob store. Keys are blob pathnames; nothing is publicly
 * readable, so every read goes through the API with the store's token.
 */
export function createVercelBlobStorage(
  config: VercelBlobStorageConfig,
  api: VercelBlobApi = sdk,
): ObjectStorage {
  const { token } = config;
  return {
    bucket: 'vercel-blob',

    async put(key, body, contentType) {
      await api.put(key, Buffer.from(body.buffer, body.byteOffset, body.byteLength), {
        access: 'private',
        contentType,
        token,
        // Same as S3: writing a key again replaces it.
        allowOverwrite: true,
        addRandomSuffix: false,
      });
    },

    async get(key) {
      const res = await api.get(readPath(key), { access: 'private', token, useCache: false });
      if (res?.statusCode !== 200) throw new ObjectNotFoundError(key);
      return new Uint8Array(await new Response(res.stream).arrayBuffer());
    },

    async openStream(key) {
      const res = await api.get(readPath(key), { access: 'private', token, useCache: false });
      if (res?.statusCode !== 200) throw new ObjectNotFoundError(key);
      return res.stream;
    },

    async delete(key) {
      // del() does not throw for missing blobs, like S3's DeleteObject.
      await api.del(key, { token });
    },

    async ping() {
      try {
        await api.head(PING_KEY, { token });
      } catch (err) {
        if (err instanceof BlobNotFoundError) return;
        throw err;
      }
    },

    ensureBucket() {
      // A Blob store is created in the Vercel dashboard, not from code.
      return Promise.resolve();
    },

    async createUploadToken(key, options) {
      return api.generateClientToken({
        token,
        pathname: key,
        allowedContentTypes: [options.contentType],
        maximumSizeInBytes: options.maxBytes,
        validUntil: options.validUntil.getTime(),
        addRandomSuffix: false,
        allowOverwrite: false,
      });
    },
  };
}
