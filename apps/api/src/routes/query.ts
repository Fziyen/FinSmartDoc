import {
  ANSWER_JSON_SCHEMA,
  EmbeddingError,
  LlmError,
  LlmRefusalError,
  PreparedQueryError,
  answerQuestion,
  canReadDocument,
  failAnswer,
  finishAnswer,
  loadPendingQuery,
  parseModelAnswer,
  prepareAnswer,
} from '@finsmartdoc/core';
import { and, chunks, documentUnits, documents, eq } from '@finsmartdoc/db';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { actorOf, requireUser } from '../auth/guard.js';
import { cloudQuota, reserveCloudAnswer, settleUsage } from '../demo/quota.js';
import { AppError, notFound } from '../errors.js';
import type { ServerDeps } from '../server.js';
import { SheetSchema, sheetColumns, toSheet } from './sheet.js';

const QueryBody = z.object({
  question: z.string().trim().min(1).max(2000),
  topK: z.number().int().min(1).max(20).optional(),
  documentIds: z.array(z.uuid()).max(50).optional(),
  /** Server-side answers use the metered cloud model; local answers use /query/local/*. */
  model: z.literal('cloud').default('cloud'),
});

/** A pending local answer may take this long (small models on laptops are slow). */
const LOCAL_ANSWER_MAX_AGE_MS = 10 * 60_000;

const LocalProviderId = z.enum(['lmstudio', 'ollama', 'openai-compatible']);

const PrepareBody = z.object({
  question: z.string().trim().min(1).max(2000),
  topK: z.number().int().min(1).max(20).optional(),
  documentIds: z.array(z.uuid()).max(50).optional(),
  provider: LocalProviderId,
  model: z.string().trim().min(1).max(200),
});

const CompleteBody = z.object({
  /** The model's raw output; parsed and validated here, never trusted. */
  output: z.string().max(64 * 1024),
  model: z.string().trim().min(1).max(200),
  generateMs: z.number().int().min(0).max(LOCAL_ANSWER_MAX_AGE_MS),
  usage: z
    .object({
      inputTokens: z.number().int().min(0).max(10_000_000),
      outputTokens: z.number().int().min(0).max(10_000_000),
    })
    .nullable()
    .optional(),
});

const FailBody = z.object({
  error: z.string().trim().min(1).max(500),
  model: z.string().trim().max(200).optional(),
  generateMs: z.number().int().min(0).max(LOCAL_ANSWER_MAX_AGE_MS).optional(),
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
  sheetName: z.string().nullable(),
  rowStart: z.number().nullable(),
  rowEnd: z.number().nullable(),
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
  model: z.object({
    tier: z.enum(['local', 'cloud']),
    name: z.string(),
    /** Local answers: which kind of server produced it. */
    provider: z.string().nullable(),
  }),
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
    sheetName: z.string().nullable(),
    rowStart: z.number().nullable(),
    rowEnd: z.number().nullable(),
    charStart: z.number(),
    charEnd: z.number(),
    language: z.string(),
    content: z.string(),
  }),
  unit: z.object({
    id: z.uuid(),
    kind: z.enum(['page', 'section', 'sheet']),
    pageNumber: z.number().nullable(),
    headingPath: z.array(z.string()).nullable(),
    text: z.string(),
    /** Sheet units only: the table to render. */
    sheet: SheetSchema.nullable(),
  }),
});

export const queryRoutes: FastifyPluginAsyncZod<{ deps: ServerDeps }> = (app, { deps }) => {
  const { db, embedder, config } = deps;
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
      const provider = deps.cloudLlm;
      if (!provider) {
        throw new AppError(
          503,
          'model_unavailable',
          'The cloud model is not configured on this server. Use a local model on your computer.',
        );
      }
      const actor = actorOf(request);
      // Cloud answers cost money: take a quota slot first (429 when none is left), and
      // cap the retrieved context so one answer's input tokens stay bounded.
      const reservation = await reserveCloudAnswer(quotaDeps, actor, provider.model);
      const k = topK ?? config.retrieval.topK;
      try {
        const result = await answerQuestion(
          { db, embedder, llm: provider, now: deps.now },
          question,
          user,
          {
            topK: Math.min(k, config.demo.cloud.maxTopK),
            candidates: config.retrieval.candidates,
            rrfK: config.retrieval.rrfK,
            ...(documentIds ? { documentIds } : {}),
          },
        );
        await settleUsage(db, reservation, {
          ok: true,
          inputTokens: result.usage.inputTokens,
          outputTokens: result.usage.outputTokens,
        });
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
          model: { tier: model, name: provider.model, provider: null },
          quota: await cloudQuota(quotaDeps, actor),
          queryId: result.queryId,
          answer: result.answer,
          found: result.found,
          citations: result.citations,
          timings: result.timings,
        };
      } catch (err) {
        // A failed call is not charged to the account's quota.
        await settleUsage(db, reservation, { ok: false });
        throw toHttpError(err);
      }
    },
  );

  // --- Local tier: the user's own AI server generates, in their browser ---------------
  // 1. prepare: retrieval + prompt (logged as pending). 2. The browser runs the prompt on
  // LM Studio / Ollama / any OpenAI-compatible server. 3. complete: the raw output is
  // parsed and its citations validated against the chunks retrieved in step 1.

  app.post(
    '/query/local/prepare',
    { config: { rateLimit: config.rateLimits.query }, schema: { body: PrepareBody } },
    async (request) => {
      const user = requireUser(request);
      const { question, topK, documentIds, provider, model } = request.body;
      const prepared = await prepareAnswer({ db, embedder, now: deps.now }, question, user, {
        topK: topK ?? config.retrieval.topK,
        candidates: config.retrieval.candidates,
        rrfK: config.retrieval.rrfK,
        ...(documentIds ? { documentIds } : {}),
        tier: 'local',
        provider,
        model,
      }).catch((err: unknown) => {
        throw toHttpError(err);
      });
      if (prepared.kind === 'answered') {
        const r = prepared.result;
        return {
          status: 'answered' as const,
          result: {
            model: { tier: 'local' as const, name: model, provider },
            quota: null,
            queryId: r.queryId,
            answer: r.answer,
            found: r.found,
            citations: r.citations,
            timings: r.timings,
          },
        };
      }
      return {
        status: 'prompt' as const,
        queryId: prepared.queryId,
        messages: prepared.prompt.messages,
        jsonSchema: ANSWER_JSON_SCHEMA,
        expiresAt: new Date(deps.now().getTime() + LOCAL_ANSWER_MAX_AGE_MS).toISOString(),
      };
    },
  );

  app.post(
    '/query/local/:id/complete',
    {
      bodyLimit: 80 * 1024,
      schema: {
        params: z.object({ id: z.uuid() }),
        body: CompleteBody,
        response: { 200: QueryResponse },
      },
    },
    async (request) => {
      const user = requireUser(request);
      const { id } = request.params;
      const { output, model, generateMs, usage } = request.body;
      const pending = await loadPendingQuery(db, user, id, {
        now: deps.now(),
        maxAgeMs: LOCAL_ANSWER_MAX_AGE_MS,
      }).catch((err: unknown) => {
        throw toHttpError(err);
      });
      let parsed;
      try {
        parsed = parseModelAnswer(output);
      } catch (err) {
        await failAnswer({ db, now: deps.now }, id, (err as Error).message, { model, generateMs });
        throw new AppError(
          422,
          'invalid_model_output',
          `${(err as Error).message}. Try again, or pick a larger model.`,
        );
      }
      const result = await finishAnswer({ db, now: deps.now }, id, pending.chunks, parsed, {
        model,
        generateMs,
        usage: {
          inputTokens: usage?.inputTokens ?? 0,
          outputTokens: usage?.outputTokens ?? 0,
          cacheReadTokens: 0,
        },
      });
      return {
        model: { tier: 'local' as const, name: model, provider: pending.provider },
        quota: null,
        queryId: result.queryId,
        answer: result.answer,
        found: result.found,
        citations: result.citations,
        timings: result.timings,
      };
    },
  );

  app.post(
    '/query/local/:id/fail',
    { bodyLimit: 4 * 1024, schema: { params: z.object({ id: z.uuid() }), body: FailBody } },
    async (request, reply) => {
      const user = requireUser(request);
      await loadPendingQuery(db, user, request.params.id, {
        now: deps.now(),
        maxAgeMs: LOCAL_ANSWER_MAX_AGE_MS,
      }).catch((err: unknown) => {
        throw toHttpError(err);
      });
      await failAnswer({ db, now: deps.now }, request.params.id, request.body.error, {
        model: request.body.model,
        generateMs: request.body.generateMs,
      });
      return reply.status(204).send();
    },
  );

  /** The citation viewer: a chunk plus the full text of its page, section or sheet. */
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
            sheetName: chunks.sheetName,
            rowStart: chunks.rowStart,
            rowEnd: chunks.rowEnd,
            charStart: chunks.charStart,
            charEnd: chunks.charEnd,
            language: chunks.language,
            content: chunks.content,
          },
          unit: {
            ...sheetColumns,
            id: documentUnits.id,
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
      const { unit } = row;
      return {
        chunk: row.chunk,
        unit: {
          id: unit.id,
          kind: unit.kind,
          pageNumber: unit.pageNumber,
          headingPath: unit.headingPath,
          text: unit.text,
          sheet: toSheet(unit),
        },
      };
    },
  );

  return Promise.resolve();
};

function toHttpError(err: unknown): unknown {
  if (err instanceof PreparedQueryError) {
    const status = err.code === 'not_found' ? 404 : err.code === 'completed' ? 409 : 410;
    return new AppError(status, `query_${err.code}`, err.message);
  }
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
