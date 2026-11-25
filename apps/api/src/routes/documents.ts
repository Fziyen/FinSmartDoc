import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import {
  CSV_MIME,
  DOCX_MIME,
  PDF_MIME,
  XLSX_MIME,
  canReadDocument,
  type SupportedMimeType,
  type UserContext,
} from '@finsmartdoc/core';
import {
  and,
  asc,
  count,
  desc,
  documentUnits,
  documents,
  eq,
  ingestionRuns,
  sql,
  type Db,
} from '@finsmartdoc/db';
import { ObjectNotFoundError, documentObjectKey } from '@finsmartdoc/storage';
import type { FastifyBaseLogger } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { actorOf, requireUser } from '../auth/guard.js';
import { DEMO_OWNER_ID } from '../demo/config.js';
import { checkUploadAllowed, recordUpload, type Actor } from '../demo/quota.js';
import {
  badRequest,
  conflict,
  forbidden,
  notFound,
  payloadTooLarge,
  unsupportedMediaType,
} from '../errors.js';
import { detectFileType } from '../file-type.js';
import type { ServerDeps } from '../server.js';
import { SheetSchema, sheetColumns, toSheet } from './sheet.js';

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
  chunkCount: z.number(),
  isOwner: z.boolean(),
  /** Part of the shared demo library (read-only for everyone). */
  isSample: z.boolean(),
});

const IngestionRunSchema = z.object({
  status: z.enum(['running', 'succeeded', 'failed']),
  parseMs: z.number().nullable(),
  chunkMs: z.number().nullable(),
  embedMs: z.number().nullable(),
  totalMs: z.number().nullable(),
  embeddingModel: z.string().nullable(),
  embeddingTokens: z.number().nullable(),
  startedAt: z.date(),
  finishedAt: z.date().nullable(),
});

const DocumentDetail = DocumentSummary.extend({
  unitCount: z.number(),
  /** Most recent ingestion attempt, with per-stage timings (design rule 6). */
  latestRun: IngestionRunSchema.nullable(),
});

const UnitSchema = z.object({
  id: z.uuid(),
  kind: z.enum(['page', 'section', 'sheet']),
  ordinal: z.number(),
  pageNumber: z.number().nullable(),
  headingPath: z.array(z.string()).nullable(),
  text: z.string(),
  /** Sheet units only: the table to render. */
  sheet: SheetSchema.nullable(),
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
  // Qualified explicitly: inside a select list drizzle renders columns unqualified, and a bare
  // "id" in this subquery would resolve to chunks.id.
  chunkCount: sql<number>`(select count(*)::int from chunks c where c.document_id = "documents"."id")`,
};

const isSampleColumn = sql<boolean>`(${documents.ownerId} = ${DEMO_OWNER_ID})`.as('is_sample');

const isOwnerColumn = (user: UserContext) =>
  sql<boolean>`(${documents.ownerId} = ${user.userId})`.as('is_owner');

export const documentRoutes: FastifyPluginAsyncZod<{ deps: ServerDeps }> = (app, { deps }) => {
  const { db, storage, queue, config } = deps;
  const quotaDeps = { db, limits: config.demo, now: deps.now };

  app.post(
    '/documents',
    {
      schema: {
        response: { 201: z.object({ id: z.uuid(), status: z.literal('queued') }) },
      },
    },
    async (request, reply) => {
      const user = requireUser(request);
      const actor = actorOf(request);
      // Count limits first, before reading the body.
      await checkUploadAllowed(quotaDeps, actor, 0);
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
      if (bytes.byteLength > config.maxUploadBytes) throw payloadTooLarge(config.maxUploadBytes);
      await checkUploadAllowed(quotaDeps, actor, bytes.byteLength);

      const filename = file.filename || 'upload';
      const id = randomUUID();
      await register({
        user,
        actor,
        id,
        filename,
        declaredMime: file.mimetype,
        bytes,
        storageKey: documentObjectKey(user.userId, id, filename),
        stored: false,
        log: request.log,
      });
      return reply.status(201).send({ id, status: 'queued' as const });
    },
  );

  /**
   * Everything after the bytes are in hand, for both upload paths: type sniffing,
   * duplicate check, storing (multipart only), the database row and the ingest job.
   * A direct upload's blob is deleted when any check rejects it.
   */
  async function register(input: {
    user: UserContext;
    actor: Actor;
    id: string;
    filename: string;
    declaredMime: string;
    bytes: Uint8Array;
    storageKey: string;
    /** The file is already in storage (direct upload). */
    stored: boolean;
    log: FastifyBaseLogger;
  }): Promise<void> {
    const { user, actor, id, filename, bytes, storageKey } = input;
    const discard = () =>
      input.stored ? storage.delete(storageKey).catch(() => undefined) : Promise.resolve();
    try {
      if (bytes.byteLength === 0) throw badRequest('The uploaded file is empty');
      await checkUploadAllowed(quotaDeps, actor, bytes.byteLength);
      const mimeType = detectFileType(bytes, filename, input.declaredMime);
      if (!mimeType) {
        throw unsupportedMediaType('Only PDF, DOCX, XLSX and CSV files are supported');
      }
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const existing = await findBySha(db, user, sha256);
      if (existing) {
        throw conflict('This file has already been uploaded', { documentId: existing });
      }
      if (!input.stored) await storage.put(storageKey, bytes, mimeType);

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

      await recordUpload(db, actor, deps.now());
      input.log.info(
        { documentId: id, mimeType, sizeBytes: bytes.byteLength, direct: input.stored },
        'document uploaded',
      );
    } catch (err) {
      await discard();
      throw err;
    }
  }

  // Direct uploads (Vercel Blob, ADR 0012): the browser sends the file straight to the
  // store, because serverless functions refuse request bodies over 4.5 MB. Only stores
  // that can issue upload tokens get these routes.
  const createUploadToken = storage.createUploadToken?.bind(storage);
  if (createUploadToken) {
    app.post(
      '/documents/uploads',
      {
        schema: {
          body: z.object({
            filename: z.string().min(1).max(255),
            sizeBytes: z.number().int().positive(),
          }),
          response: {
            201: z.object({
              documentId: z.uuid(),
              pathname: z.string(),
              contentType: z.string(),
              token: z.string(),
            }),
          },
        },
      },
      async (request, reply) => {
        const user = requireUser(request);
        const actor = actorOf(request);
        const { filename, sizeBytes } = request.body;
        // The size is the client's claim here; the token enforces it, and the bytes
        // are checked again when the upload is registered.
        if (sizeBytes > config.maxUploadBytes) throw payloadTooLarge(config.maxUploadBytes);
        await checkUploadAllowed(quotaDeps, actor, sizeBytes);
        const contentType = contentTypeFromName(filename);
        if (!contentType) {
          throw unsupportedMediaType('Only PDF, DOCX, XLSX and CSV files are supported');
        }
        const documentId = randomUUID();
        const pathname = documentObjectKey(user.userId, documentId, filename);
        const token = await createUploadToken(pathname, {
          contentType,
          maxBytes: Math.min(sizeBytes, config.maxUploadBytes),
          validUntil: new Date(deps.now().getTime() + UPLOAD_TOKEN_TTL_MS),
        });
        return reply.status(201).send({ documentId, pathname, contentType, token });
      },
    );

    app.post(
      '/documents/uploads/:id/complete',
      {
        schema: {
          params: z.object({ id: z.uuid() }),
          body: z.object({ filename: z.string().min(1).max(255) }),
          response: { 201: z.object({ id: z.uuid(), status: z.literal('queued') }) },
        },
      },
      async (request, reply) => {
        const user = requireUser(request);
        const actor = actorOf(request);
        const id = request.params.id;
        const { filename } = request.body;
        // The key is rebuilt from the session's user id, so nobody can register a blob
        // under another user's prefix.
        const storageKey = documentObjectKey(user.userId, id, filename);
        const [taken] = await db
          .select({ id: documents.id })
          .from(documents)
          .where(eq(documents.id, id));
        if (taken) throw conflict('This upload is already registered', { documentId: id });

        let bytes: Uint8Array;
        try {
          bytes = await storage.get(storageKey);
        } catch (err) {
          if (err instanceof ObjectNotFoundError) throw badRequest('No uploaded file was found');
          throw err;
        }
        await register({
          user,
          actor,
          id,
          filename,
          declaredMime: contentTypeFromName(filename) ?? '',
          bytes,
          storageKey,
          stored: true,
          log: request.log,
        });
        return reply.status(201).send({ id, status: 'queued' as const });
      },
    );
  }

  app.get(
    '/documents',
    { schema: { response: { 200: z.object({ documents: z.array(DocumentSummary) }) } } },
    async (request) => {
      const user = requireUser(request);
      const rows = await db
        .select({ ...summaryColumns, isOwner: isOwnerColumn(user), isSample: isSampleColumn })
        .from(documents)
        .where(canReadDocument(user))
        .orderBy(desc(documents.createdAt))
        .limit(200);
      // Inline ingestion has no worker: the web app polls this list while documents are
      // waiting, which doubles as the signal to pick up retries and leftovers.
      if (rows.some((d) => d.status === 'queued' || d.status === 'processing')) queue.kick?.();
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
      const user = requireUser(request);
      const [doc] = await db
        .select({ ...summaryColumns, isOwner: isOwnerColumn(user), isSample: isSampleColumn })
        .from(documents)
        .where(and(eq(documents.id, request.params.id), canReadDocument(user)));
      if (!doc) throw notFound('Document');

      const [[units], [latestRun]] = await Promise.all([
        db.select({ n: count() }).from(documentUnits).where(eq(documentUnits.documentId, doc.id)),
        db
          .select({
            status: ingestionRuns.status,
            parseMs: ingestionRuns.parseMs,
            chunkMs: ingestionRuns.chunkMs,
            embedMs: ingestionRuns.embedMs,
            totalMs: ingestionRuns.totalMs,
            embeddingModel: ingestionRuns.embeddingModel,
            embeddingTokens: ingestionRuns.embeddingTokens,
            startedAt: ingestionRuns.startedAt,
            finishedAt: ingestionRuns.finishedAt,
          })
          .from(ingestionRuns)
          .where(eq(ingestionRuns.documentId, doc.id))
          .orderBy(desc(ingestionRuns.startedAt))
          .limit(1),
      ]);
      return { ...doc, unitCount: units?.n ?? 0, latestRun: latestRun ?? null };
    },
  );

  /** Deletes a document, everything derived from it, and its original file. Owner only. */
  app.delete(
    '/documents/:id',
    { schema: { params: z.object({ id: z.uuid() }) } },
    async (request, reply) => {
      const user = requireUser(request);
      const [doc] = await db
        .select({ id: documents.id, ownerId: documents.ownerId, storageKey: documents.storageKey })
        .from(documents)
        .where(and(eq(documents.id, request.params.id), canReadDocument(user)));
      if (!doc) throw notFound('Document');
      if (doc.ownerId !== user.userId) throw forbidden('Only the owner can delete this document');

      // Cascades to units, chunks, embeddings and ingestion runs.
      await db.delete(documents).where(eq(documents.id, doc.id));
      try {
        await storage.delete(doc.storageKey);
      } catch (err) {
        // The database row is gone, so the document is deleted for users; log the orphan.
        request.log.warn({ err, storageKey: doc.storageKey }, 'could not delete stored file');
      }
      request.log.info({ documentId: doc.id }, 'document deleted');
      return reply.status(204).send();
    },
  );

  /** The original uploaded file, for in-browser preview (inline) or download. */
  app.get(
    '/documents/:id/file',
    { schema: { params: z.object({ id: z.uuid() }) } },
    async (request, reply) => {
      const user = requireUser(request);
      const [doc] = await db
        .select({
          storageKey: documents.storageKey,
          mimeType: documents.mimeType,
          filename: documents.filename,
        })
        .from(documents)
        .where(and(eq(documents.id, request.params.id), canReadDocument(user)));
      if (!doc) throw notFound('Document');
      // Streamed when the store supports it: serverless responses over 4.5 MB must be.
      const body = storage.openStream
        ? Readable.fromWeb((await storage.openStream(doc.storageKey)) as WebReadableStream)
        : Buffer.from(await storage.get(doc.storageKey));
      return reply
        .header('content-type', doc.mimeType)
        .header(
          'content-disposition',
          `inline; filename*=UTF-8''${encodeURIComponent(doc.filename)}`,
        )
        .header('x-content-type-options', 'nosniff')
        .header('cache-control', 'private, max-age=300')
        .send(body);
    },
  );

  /** Extracted text per page (PDF), section (DOCX) or sheet (XLSX/CSV), for the preview. */
  app.get(
    '/documents/:id/units',
    {
      schema: {
        params: z.object({ id: z.uuid() }),
        response: { 200: z.object({ units: z.array(UnitSchema) }) },
      },
    },
    async (request) => {
      const user = requireUser(request);
      const [doc] = await db
        .select({ id: documents.id })
        .from(documents)
        .where(and(eq(documents.id, request.params.id), canReadDocument(user)));
      if (!doc) throw notFound('Document');
      const rows = await db
        .select({
          ...sheetColumns,
          id: documentUnits.id,
          ordinal: documentUnits.ordinal,
          pageNumber: documentUnits.pageNumber,
          headingPath: documentUnits.headingPath,
          text: documentUnits.text,
        })
        .from(documentUnits)
        .where(eq(documentUnits.documentId, doc.id))
        .orderBy(asc(documentUnits.ordinal));
      return {
        units: rows.map((u) => ({
          id: u.id,
          kind: u.kind,
          ordinal: u.ordinal,
          pageNumber: u.pageNumber,
          headingPath: u.headingPath,
          text: u.text,
          sheet: toSheet(u),
        })),
      };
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

/** How long the browser has to start a direct upload. */
const UPLOAD_TOKEN_TTL_MS = 15 * 60_000;

/** The type a direct upload is stored with, from its name; the bytes are sniffed later. */
function contentTypeFromName(filename: string): SupportedMimeType | null {
  const ext = /\.([a-z]+)$/i.exec(filename)?.[1]?.toLowerCase();
  switch (ext) {
    case 'pdf':
      return PDF_MIME;
    case 'docx':
      return DOCX_MIME;
    case 'xlsx':
      return XLSX_MIME;
    case 'csv':
      return CSV_MIME;
    default:
      return null;
  }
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
