import { queryLogs, type Db } from '@finsmartdoc/db';
import type { EmbeddingProvider } from '../embedding/provider.js';
import { resolveCitations, type Citation } from '../generation/citations.js';
import { notFoundMessage, toContextChunks } from '../generation/prompt.js';
import type { LlmProvider, LlmUsage } from '../generation/provider.js';
import {
  DEFAULT_RETRIEVAL_OPTIONS,
  retrieve,
  type RetrievalOptions,
} from '../retrieval/retrieve.js';
import { StageTimer, type Clock } from '../timing.js';
import type { UserContext } from '../user-context.js';

export interface AnswerDeps {
  db: Db;
  embedder: EmbeddingProvider;
  llm: LlmProvider;
  clock?: Clock;
}

export interface AnswerResult {
  queryId: string;
  answer: string;
  found: boolean;
  citations: Citation[];
  timings: { embedMs: number; retrieveMs: number; generateMs: number; totalMs: number };
  usage: { embeddingTokens: number } & LlmUsage;
}

/**
 * Question → hybrid retrieval → answer with validated citations.
 * Every call writes one query_logs row with per-stage timings and token usage
 * (design rule 6), including calls that fail.
 */
export async function answerQuestion(
  deps: AnswerDeps,
  question: string,
  user: UserContext,
  options: RetrievalOptions = {},
): Promise<AnswerResult> {
  const timer = new StageTimer<'generate'>(deps.clock);
  const topK = options.topK ?? DEFAULT_RETRIEVAL_OPTIONS.topK;
  const log: Partial<typeof queryLogs.$inferInsert> = {};
  let usage: AnswerResult['usage'] = {
    embeddingTokens: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
  };

  const writeLog = async (fields: Partial<typeof queryLogs.$inferInsert>): Promise<string> => {
    const [row] = await deps.db
      .insert(queryLogs)
      .values({
        userId: user.userId,
        question,
        topK,
        embeddingModel: deps.embedder.model,
        embeddingTokens: usage.embeddingTokens,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        cacheReadTokens: usage.cacheReadTokens,
        totalMs: timer.totalMs(),
        ...log,
        ...fields,
      })
      .returning({ id: queryLogs.id });
    if (!row) throw new Error('could not write query log');
    return row.id;
  };

  try {
    const retrieval = await retrieve(deps, question, user, options);
    usage = { ...usage, embeddingTokens: retrieval.usage.embeddingTokens };
    Object.assign(log, {
      queryLanguage: retrieval.queryLanguage,
      embedMs: retrieval.timings.embedMs,
      retrieveMs: retrieval.timings.searchMs,
      retrieved: retrieval.chunks.map((c, i) => ({
        chunkId: c.chunkId,
        rank: i + 1,
        vectorRank: c.vectorRank,
        textRank: c.textRank,
        score: c.score,
      })),
    });

    // Nothing retrieved: abstain without spending an LLM call.
    if (retrieval.chunks.length === 0) {
      const answer = notFoundMessage(retrieval.queryLanguage);
      const queryId = await writeLog({ answer, abstained: true, citations: [] });
      return {
        queryId,
        answer,
        found: false,
        citations: [],
        timings: {
          embedMs: retrieval.timings.embedMs,
          retrieveMs: retrieval.timings.searchMs,
          generateMs: 0,
          totalMs: timer.totalMs(),
        },
        usage,
      };
    }

    const generated = await timer.time('generate', () =>
      deps.llm.generateAnswer({ question, chunks: toContextChunks(retrieval.chunks) }),
    );
    usage = { ...usage, ...generated.usage };
    const resolved = resolveCitations(generated.answer, retrieval.chunks);

    const queryId = await writeLog({
      llmModel: generated.model,
      generateMs: timer.timings.generate ?? null,
      answer: resolved.answer,
      abstained: !resolved.found,
      citations: resolved.citations.map((c) => ({
        chunkId: c.chunkId,
        quote: c.snippet,
        quoteVerified: c.quoteVerified,
      })),
    });

    return {
      queryId,
      answer: resolved.answer,
      found: resolved.found,
      citations: resolved.citations,
      timings: {
        embedMs: retrieval.timings.embedMs,
        retrieveMs: retrieval.timings.searchMs,
        generateMs: timer.timings.generate ?? 0,
        totalMs: timer.totalMs(),
      },
      usage,
    };
  } catch (err) {
    await writeLog({
      llmModel: deps.llm.model,
      generateMs: timer.timings.generate ?? null,
      error: err instanceof Error ? err.message : String(err),
    }).catch(() => undefined); // never mask the original error
    throw err;
  }
}
