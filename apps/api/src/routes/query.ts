import {
  EmbeddingError,
  LlmError,
  LlmRefusalError,
  answerQuestion,
  canReadDocument,
} from '@finsmartdoc/core';
import { and, chunks, documentUnits, documents, eq } from '@finsmartdoc/db';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { actorOf, requireUser } from '../auth/guard.js';
import { cloudQuota, reserveCloudAnswer, settleUsage } from '../demo/quota.js';
import { AppError, notFound } from '../errors.js';
import type { ServerDeps } from '../server.js';

const QueryBody = z.object({
  question: z.string().trim().min(1).max(2000),
  topK: z.number().int().min(1).max(20).optional(),
  documentIds: z.array(z.uuid()).max(50).optional(),
  /** 'local' (Ollama, no daily quota) or 'cloud' (metered, see the demo limits). */
  model: z.enum(['local', 'cloud']).default('local'),
});

const CitationSchema = z.object({
  alias: z.string(),
  chunkId: z.uuid(),
  documentId: z.uuid(),
  documentTitle: z.string(),
  filename: z.string(),
  unitId: z.uuid(),
  pageNumber: z.number().nullable(),
  headingPath: z.array(z.string()).nullable(),
  sectionHeading: z.string().nullable(),
  paragraphStart: z.number().nullable(),
  paragraphEnd: z.number().nullable(),
  location: z.string(),
  snippet: z.string(),
  quoteVerified: z.boolean(),
  highlight: z.object({ charStart: z.number(), charEnd: z.number() }),
});

const QuotaSchema = z.object({
  limit: z.number(),
  used: z.number(),
  remaining: z.number(),
  resetsAt: z.string(),
  blockedBy: z.string().nullable(),
});

const QueryResponse = z.object({
  model: z.object({ tier: z.enum(['local', 'cloud']), name: z.string() }),
  /** Cloud answers only: the account's remaining quota after this answer. */
  quota: QuotaSchema.nullable(),
  queryId: z.uuid(),
  answer: z.string(),
  found: z.boolean(),
  citations: z.array(CitationSchema),
  timings: z.object({
    embedMs: z.number(),
    retrieveMs: z.number(),
    generateMs: z.number(),
    totalMs: z.number(),
  }),
});

const ChunkResponse = z.object({
  chunk: z.object({
    id: z.uuid(),
    documentId: z.uuid(),
    documentTitle: z.string(),
    filename: z.string(),
    pageNumber: z.number().nullable(),
    sectionHeading: z.string().nullable(),
    paragraphStart: z.number().nullable(),
    paragraphEnd: z.number().nullable(),
    charStart: z.number(),
    charEnd: z.number(),
    language: z.string(),
    content: z.string(),
  }),
  unit: z.object({
    id: z.uuid(),
    kind: z.enum(['page', 'section']),
    pageNumber: z.number().nullable(),
    headingPath: z.array(z.string()).nullable(),
    text: z.string(),
  }),
});

export const queryRoutes: FastifyPluginAsyncZod<{ deps: ServerDeps }> = (app, { deps }) => {
  const { db, embedder, llm, config } = deps;
  const quotaDeps = { db, limits: config.demo, now: deps.now };

  app.post(
    '/query',
    {
      config: { rateLimit: config.rateLimits.query },
      schema: { body: QueryBody, response: { 200: QueryResponse } },
    },
    async (request) => {
      const user = requireUser(request);
      const { question, topK, documentIds, model } = request.body;
      const provider = model === 'cloud' ? deps.cloudLlm : llm;
      if (!provider) {
        throw new AppError(
          503,
          'model_unavailable',
          'The cloud model is not configured on this server. Use the local model.',
        );
      }
      const actor = actorOf(request);
      // Cloud answers cost money: take a quota slot first (429 when none is left), and
      // cap the retrieved context so one answer's input tokens stay bounded.
      const reservation =
        model === 'cloud' ? await reserveCloudAnswer(quotaDeps, actor, provider.model) : null;
      const k = topK ?? config.retrieval.topK;
      try {
        const result = await answerQuestion({ db, embedder, llm: provider }, question, user, {
          topK: model === 'cloud' ? Math.min(k, config.demo.cloud.maxTopK) : k,
          candidates: config.retrieval.candidates,
          rrfK: config.retrieval.rrfK,
          ...(documentIds ? { documentIds } : {}),
        });
        if (reservation) {
          await settleUsage(db, reservation, {
            ok: true,
            inputTokens: result.usage.inputTokens,
            outputTokens: result.usage.outputTokens,
          });
        }
        request.log.info(
          {
            queryId: result.queryId,
            model,
            found: result.found,
            citations: result.citations.length,
            timings: result.timings,
          },
          'query answered',
        );
        return {
          model: { tier: model, name: provider.model },
          quota: reservation ? await cloudQuota(quotaDeps, actor) : null,
          queryId: result.queryId,
          answer: result.answer,
          found: result.found,
          citations: result.citations,
          timings: result.timings,
        };
      } catch (err) {
        // A failed call is not charged to the account's quota.
        if (reservation) await settleUsage(db, reservation, { ok: false });
        throw toHttpError(err);
      }
    },
  );

  /** The citation viewer: a chunk plus the full text of its page or section. */
  app.get(
    '/chunks/:id',
    { schema: { params: z.object({ id: z.uuid() }), response: { 200: ChunkResponse } } },
    async (request) => {
      const user = requireUser(request);
      const [row] = await db
        .select({
          chunk: {
            id: chunks.id,
            documentId: chunks.documentId,
            documentTitle: documents.title,
            filename: documents.filename,
            pageNumber: chunks.pageNumber,
            sectionHeading: chunks.sectionHeading,
            paragraphStart: chunks.paragraphStart,
            paragraphEnd: chunks.paragraphEnd,
            charStart: chunks.charStart,
            charEnd: chunks.charEnd,
            language: chunks.language,
            content: chunks.content,
          },
          unit: {
            id: documentUnits.id,
            kind: documentUnits.kind,
            pageNumber: documentUnits.pageNumber,
            headingPath: documentUnits.headingPath,
            text: documentUnits.text,
          },
        })
        .from(chunks)
        .innerJoin(documents, eq(documents.id, chunks.documentId))
        .innerJoin(documentUnits, eq(documentUnits.id, chunks.unitId))
        .where(and(eq(chunks.id, request.params.id), canReadDocument(user)));
      if (!row) throw notFound('Chunk');
      return row;
    },
  );

  return Promise.resolve();
};

function toHttpError(err: unknown): unknown {
  if (err instanceof LlmRefusalError) {
    return new AppError(422, 'refused', 'The model declined to answer this question');
  }
  if ((err instanceof LlmError || err instanceof EmbeddingError) && err.retryable) {
    return new AppError(503, 'upstream_unavailable', 'A model provider is temporarily unavailable');
  }
  if (err instanceof LlmError || err instanceof EmbeddingError) {
    return new AppError(502, 'upstream_error', 'A model provider returned an error');
  }
  return err;
}
