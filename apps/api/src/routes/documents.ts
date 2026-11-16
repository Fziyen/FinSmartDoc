import { createHash, randomUUID } from 'node:crypto';
import { canReadDocument, type UserContext } from '@finsmartdoc/core';
import { and, chunks, count, desc, documentUnits, documents, eq, type Db } from '@finsmartdoc/db';
import { documentObjectKey } from '@finsmartdoc/storage';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { resolveUserContext } from '../auth/dev-user.js';
import {
  badRequest,
  conflict,
  notFound,
  payloadTooLarge,
  unsupportedMediaType,
} from '../errors.js';
import { detectFileType } from '../file-type.js';
import type { ServerDeps } from '../server.js';

const DocumentSummary = z.object({
  id: z.uuid(),
  title: z.string(),
  filename: z.string(),
  mimeType: z.string(),
  sizeBytes: z.number(),
  status: z.enum(['queued', 'processing', 'ready', 'failed']),
  error: z.string().nullable(),
  language: z.string().nullable(),
  pageCount: z.number().nullable(),
  createdAt: z.date(),
  processedAt: z.date().nullable(),
});

const DocumentDetail = DocumentSummary.extend({
  unitCount: z.number(),
  chunkCount: z.number(),
});

const summaryColumns = {
  id: documents.id,
  title: documents.title,
  filename: documents.filename,
  mimeType: documents.mimeType,
  sizeBytes: documents.sizeBytes,
  status: documents.status,
  error: documents.error,
  language: documents.language,
  pageCount: documents.pageCount,
  createdAt: documents.createdAt,
  processedAt: documents.processedAt,
};

export const documentRoutes: FastifyPluginAsyncZod<{ deps: ServerDeps }> = (app, { deps }) => {
  const { db, storage, queue, config } = deps;

  app.post(
    '/documents',
    {
      schema: {
        response: { 201: z.object({ id: z.uuid(), status: z.literal('queued') }) },
      },
    },
    async (request, reply) => {
      const user = resolveUserContext(request, config.devUserId);
      const file = await request.file();
      if (!file) throw badRequest('Expected a multipart "file" field');

      let bytes: Buffer;
      try {
        bytes = await file.toBuffer();
      } catch (err) {
        if (isFileTooLarge(err)) throw payloadTooLarge(config.maxUploadBytes);
        throw err;
      }
      if (bytes.byteLength === 0) throw badRequest('The uploaded file is empty');

      const filename = file.filename || 'upload';
      const mimeType = detectFileType(bytes, filename, file.mimetype);
      if (!mimeType) throw unsupportedMediaType('Only PDF and DOCX files are supported');

      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const existing = await findBySha(db, user, sha256);
      if (existing) {
        throw conflict('This file has already been uploaded', { documentId: existing });
      }

      const id = randomUUID();
      const storageKey = documentObjectKey(user.userId, id, filename);
      await storage.put(storageKey, bytes, mimeType);

      try {
        await db.insert(documents).values({
          id,
          ownerId: user.userId,
          title: titleFromFilename(filename),
          filename,
          mimeType,
          sizeBytes: bytes.byteLength,
          sha256,
          storageKey,
        });
      } catch (err) {
        await storage.delete(storageKey).catch(() => undefined);
        // Lost a race against a concurrent upload of the same file.
        const raced = await findBySha(db, user, sha256);
        if (raced) throw conflict('This file has already been uploaded', { documentId: raced });
        throw err;
      }

      try {
        await queue.enqueueIngest({ documentId: id });
      } catch (err) {
        await db
          .update(documents)
          .set({ status: 'failed', error: 'Could not queue the document for processing' })
          .where(eq(documents.id, id));
        throw err;
      }

      request.log.info(
        { documentId: id, mimeType, sizeBytes: bytes.byteLength },
        'document uploaded',
      );
      return reply.status(201).send({ id, status: 'queued' as const });
    },
  );

  app.get(
    '/documents',
    { schema: { response: { 200: z.object({ documents: z.array(DocumentSummary) }) } } },
    async (request) => {
      const user = resolveUserContext(request, config.devUserId);
      const rows = await db
        .select(summaryColumns)
        .from(documents)
        .where(canReadDocument(user))
        .orderBy(desc(documents.createdAt))
        .limit(200);
      return { documents: rows };
    },
  );

  app.get(
    '/documents/:id',
    {
      schema: {
        params: z.object({ id: z.uuid() }),
        response: { 200: DocumentDetail },
      },
    },
    async (request) => {
      const user = resolveUserContext(request, config.devUserId);
      const [doc] = await db
        .select(summaryColumns)
        .from(documents)
        .where(and(eq(documents.id, request.params.id), canReadDocument(user)));
      if (!doc) throw notFound('Document');

      const [[units], [chunkRows]] = await Promise.all([
        db.select({ n: count() }).from(documentUnits).where(eq(documentUnits.documentId, doc.id)),
        db.select({ n: count() }).from(chunks).where(eq(chunks.documentId, doc.id)),
      ]);
      return { ...doc, unitCount: units?.n ?? 0, chunkCount: chunkRows?.n ?? 0 };
    },
  );

  return Promise.resolve();
};

async function findBySha(db: Db, user: UserContext, sha256: string): Promise<string | null> {
  const [row] = await db
    .select({ id: documents.id })
    .from(documents)
    .where(and(eq(documents.ownerId, user.userId), eq(documents.sha256, sha256)));
  return row?.id ?? null;
}

function titleFromFilename(filename: string): string {
  const base = filename.replace(/\.[^.]+$/, '').trim();
  return base || filename;
}

function isFileTooLarge(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    err.code === 'FST_REQ_FILE_TOO_LARGE'
  );
}
