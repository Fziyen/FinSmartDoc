import {
  and,
  chunks,
  documentUnits,
  documents,
  eq,
  inArray,
  queryLogs,
  sql,
  type Db,
  type RetrievedChunkLog,
} from '@finsmartdoc/db';
import { canReadDocument } from '../access.js';
import type { EmbeddingProvider } from '../embedding/provider.js';
import { resolveCitations, type Citation } from '../generation/citations.js';
import {
  ANSWER_SYSTEM_PROMPT,
  buildUserMessage,
  notFoundMessage,
  toContextChunks,
} from '../generation/prompt.js';
import type { LlmProvider, LlmUsage, StructuredAnswer } from '../generation/provider.js';
import {
  DEFAULT_RETRIEVAL_OPTIONS,
  retrieve,
  type RankedChunk,
  type RetrievalOptions,
} from '../retrieval/retrieve.js';
import { systemClock, type Clock } from '../timing.js';
import type { UserContext } from '../user-context.js';

export interface AnswerDeps {
  db: Db;
  embedder: EmbeddingProvider;
  llm: LlmProvider;
  /** Measures durations. */
  clock?: Clock;
  /** Wall time for log timestamps. */
  now?: () => Date;
}

export interface AnswerResult {
  queryId: string;
  answer: string;
  found: boolean;
  citations: Citation[];
  timings: { embedMs: number; retrieveMs: number; generateMs: number; totalMs: number };
  usage: { embeddingTokens: number } & LlmUsage;
}

export type LlmTier = 'cloud' | 'local';

/** The prompt for any chat model: system + user message, and the JSON schema to follow. */
export interface AnswerPrompt {
  messages: { role: 'system' | 'user'; content: string }[];
}

export type PreparedAnswer =
  /** Nothing was retrieved: the abstention is already logged, no model call needed. */
  | { kind: 'answered'; result: AnswerResult }
  /** Retrieval done and logged as pending; a model must now answer `prompt`. */
  | {
      kind: 'prompt';
      queryId: string;
      chunks: RankedChunk[];
      prompt: AnswerPrompt;
      timings: { embedMs: number; retrieveMs: number };
      usage: { embeddingTokens: number };
    };

export function buildAnswerPrompt(
  question: string,
  retrieved: readonly RankedChunk[],
): AnswerPrompt {
  return {
    messages: [
      { role: 'system', content: ANSWER_SYSTEM_PROMPT },
      { role: 'user', content: buildUserMessage({ question, chunks: toContextChunks(retrieved) }) },
    ],
  };
}

const ms = (from: Date, to: Date) => Math.max(0, to.getTime() - from.getTime());

/**
 * Step 1: hybrid retrieval, logged in query_logs (design rule 6). If chunks were found,
 * the row stays pending (completed_at null) until `finishAnswer` or `failAnswer`.
 */
export async function prepareAnswer(
  deps: { db: Db; embedder: EmbeddingProvider; clock?: Clock; now?: () => Date },
  question: string,
  user: UserContext,
  options: RetrievalOptions & { tier: LlmTier; provider?: string | undefined; model?: string },
): Promise<PreparedAnswer> {
  const clock = deps.clock ?? systemClock;
  const wall = deps.now ?? (() => new Date());
  const t0 = clock.now();
  const elapsed = () => Math.round(clock.now() - t0);
  const startedAt = wall();
  const topK = options.topK ?? DEFAULT_RETRIEVAL_OPTIONS.topK;
  const base = {
    userId: user.userId,
    question,
    topK,
    embeddingModel: deps.embedder.model,
    llmTier: options.tier,
    llmProvider: options.provider ?? null,
    llmModel: options.model ?? null,
    createdAt: startedAt,
  };

  let retrieval;
  try {
    retrieval = await retrieve(deps, question, user, options);
  } catch (err) {
    await deps.db
      .insert(queryLogs)
      .values({
        ...base,
        error: err instanceof Error ? err.message : String(err),
        completedAt: wall(),
        totalMs: elapsed(),
      })
      .catch(() => undefined); // never mask the original error
    throw err;
  }

  const retrieved: RetrievedChunkLog[] = retrieval.chunks.map((c, i) => ({
    chunkId: c.chunkId,
    rank: i + 1,
    vectorRank: c.vectorRank,
    textRank: c.textRank,
    score: c.score,
  }));
  const timings = { embedMs: retrieval.timings.embedMs, retrieveMs: retrieval.timings.searchMs };
  const usage = { embeddingTokens: retrieval.usage.embeddingTokens };
  const logged = {
    ...base,
    queryLanguage: retrieval.queryLanguage,
    embedMs: timings.embedMs,
    retrieveMs: timings.retrieveMs,
    embeddingTokens: usage.embeddingTokens,
    retrieved,
  };

  // Nothing retrieved: abstain without spending a model call.
  if (retrieval.chunks.length === 0) {
    const answer = notFoundMessage(retrieval.queryLanguage);
    const totalMs = elapsed();
    const [row] = await deps.db
      .insert(queryLogs)
      .values({ ...logged, answer, abstained: true, citations: [], completedAt: wall(), totalMs })
      .returning({ id: queryLogs.id });
    if (!row) throw new Error('could not write query log');
    return {
      kind: 'answered',
      result: {
        queryId: row.id,
        answer,
        found: false,
        citations: [],
        timings: { ...timings, generateMs: 0, totalMs },
        usage: { ...usage, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 },
      },
    };
  }

  const [row] = await deps.db.insert(queryLogs).values(logged).returning({ id: queryLogs.id });
  if (!row) throw new Error('could not write query log');
  return {
    kind: 'prompt',
    queryId: row.id,
    chunks: retrieval.chunks,
    prompt: buildAnswerPrompt(question, retrieval.chunks),
    timings,
    usage,
  };
}

export class PreparedQueryError extends Error {
  constructor(
    readonly code: 'not_found' | 'expired' | 'completed',
    message: string,
  ) {
    super(message);
    this.name = 'PreparedQueryError';
  }
}

/**
 * Reloads a pending query for the user who prepared it: the retrieved chunks in their
 * original order, re-checked against the access rule. Citations from any model are
 * validated against exactly this set (design rule 5).
 */
export async function loadPendingQuery(
  db: Db,
  user: UserContext,
  queryId: string,
  opts: { now: Date; maxAgeMs: number },
): Promise<{ chunks: RankedChunk[]; provider: string | null }> {
  const [log] = await db
    .select({
      retrieved: queryLogs.retrieved,
      createdAt: queryLogs.createdAt,
      completedAt: queryLogs.completedAt,
      llmTier: queryLogs.llmTier,
      llmProvider: queryLogs.llmProvider,
    })
    .from(queryLogs)
    .where(and(eq(queryLogs.id, queryId), eq(queryLogs.userId, user.userId)))
    .limit(1);
  if (log?.llmTier !== 'local') throw new PreparedQueryError('not_found', 'Query not found');
  if (log.completedAt)
    throw new PreparedQueryError('completed', 'This question was already answered');
  if (ms(log.createdAt, opts.now) > opts.maxAgeMs) {
    throw new PreparedQueryError('expired', 'This question expired. Ask it again.');
  }

  const ids = log.retrieved.map((r) => r.chunkId);
  const rows = ids.length
    ? await db
        .select({
          chunkId: chunks.id,
          documentId: chunks.documentId,
          documentTitle: documents.title,
          filename: documents.filename,
          unitId: chunks.unitId,
          headingPath: documentUnits.headingPath,
          chunkIndex: chunks.chunkIndex,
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
        })
        .from(chunks)
        .innerJoin(documents, eq(documents.id, chunks.documentId))
        .innerJoin(documentUnits, eq(documentUnits.id, chunks.unitId))
        .where(and(inArray(chunks.id, ids), canReadDocument(user)))
    : [];
  const byId = new Map(rows.map((r) => [r.chunkId, r]));
  // Keep the retrieval order: aliases C1, C2… in the prompt depend on it. A chunk that
  // vanished (document deleted meanwhile) ends the query rather than shifting aliases.
  const ordered: RankedChunk[] = [];
  for (const r of log.retrieved) {
    const row = byId.get(r.chunkId);
    if (!row) throw new PreparedQueryError('expired', 'A document changed meanwhile. Ask again.');
    ordered.push({
      ...row,
      score: r.score,
      vectorRank: r.vectorRank,
      textRank: r.textRank,
      vectorDistance: null,
    });
  }
  return { chunks: ordered, provider: log.llmProvider };
}

/**
 * Step 2 (success): validates a model's structured answer against the retrieved chunks
 * and completes the log row. Works for any model, local or cloud.
 */
export async function finishAnswer(
  deps: { db: Db; now?: () => Date },
  queryId: string,
  retrieved: readonly RankedChunk[],
  output: StructuredAnswer,
  meta: { model: string; generateMs: number; usage: LlmUsage },
): Promise<AnswerResult> {
  const resolved = resolveCitations(output, retrieved);
  const now = (deps.now ?? (() => new Date()))();
  const [row] = await deps.db
    .update(queryLogs)
    .set({
      llmModel: meta.model,
      generateMs: Math.round(meta.generateMs),
      inputTokens: meta.usage.inputTokens,
      outputTokens: meta.usage.outputTokens,
      cacheReadTokens: meta.usage.cacheReadTokens,
      answer: resolved.answer,
      abstained: !resolved.found,
      citations: resolved.citations.map((c) => ({
        chunkId: c.chunkId,
        quote: c.snippet,
        quoteVerified: c.quoteVerified,
      })),
      completedAt: now,
      totalMs: sql`(extract(epoch from (${now}::timestamptz - ${queryLogs.createdAt})) * 1000)::int`,
    })
    .where(eq(queryLogs.id, queryId))
    .returning({
      embedMs: queryLogs.embedMs,
      retrieveMs: queryLogs.retrieveMs,
      embeddingTokens: queryLogs.embeddingTokens,
      totalMs: queryLogs.totalMs,
    });
  if (!row) throw new PreparedQueryError('not_found', 'Query not found');
  return {
    queryId,
    answer: resolved.answer,
    found: resolved.found,
    citations: resolved.citations,
    timings: {
      embedMs: row.embedMs ?? 0,
      retrieveMs: row.retrieveMs ?? 0,
      generateMs: Math.round(meta.generateMs),
      totalMs: row.totalMs ?? 0,
    },
    usage: { embeddingTokens: row.embeddingTokens ?? 0, ...meta.usage },
  };
}

/** Step 2 (failure): records why no answer was produced. */
export async function failAnswer(
  deps: { db: Db; now?: () => Date },
  queryId: string,
  error: string,
  meta: { model?: string | undefined; generateMs?: number | undefined } = {},
): Promise<void> {
  const now = (deps.now ?? (() => new Date()))();
  await deps.db
    .update(queryLogs)
    .set({
      error: error.slice(0, 1000),
      ...(meta.model ? { llmModel: meta.model } : {}),
      generateMs: meta.generateMs === undefined ? null : Math.round(meta.generateMs),
      completedAt: now,
      totalMs: sql`(extract(epoch from (${now}::timestamptz - ${queryLogs.createdAt})) * 1000)::int`,
    })
    .where(eq(queryLogs.id, queryId));
}

/**
 * Question → hybrid retrieval → answer with validated citations, all on the server
 * (the cloud tier). Every call writes one query_logs row with per-stage timings and
 * token usage (design rule 6), including calls that fail.
 */
export async function answerQuestion(
  deps: AnswerDeps,
  question: string,
  user: UserContext,
  options: RetrievalOptions = {},
): Promise<AnswerResult> {
  const clock = deps.clock ?? systemClock;
  const prepared = await prepareAnswer(deps, question, user, {
    ...options,
    // The model is recorded once it is actually called (finishAnswer / failAnswer).
    tier: 'cloud',
  });
  if (prepared.kind === 'answered') return prepared.result;

  const started = clock.now();
  try {
    const generated = await deps.llm.generateAnswer({
      question,
      chunks: toContextChunks(prepared.chunks),
    });
    return await finishAnswer(deps, prepared.queryId, prepared.chunks, generated.answer, {
      model: generated.model,
      generateMs: clock.now() - started,
      usage: generated.usage,
    });
  } catch (err) {
    await failAnswer(deps, prepared.queryId, err instanceof Error ? err.message : String(err), {
      model: deps.llm.model,
      generateMs: clock.now() - started,
    }).catch(() => undefined); // never mask the original error
    throw err;
  }
}
