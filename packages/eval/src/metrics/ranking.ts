/**
 * Ranking metrics over graded relevance (docs/PHASE2-PLAN.md §6.1).
 *
 * Relevance comes from gold evidence spans, not chunk ids: for each span, a chunk
 * has grade 2 if it contains the whole span, 1 if it covers at least 30% of it,
 * 0 otherwise. A question's grade for a chunk is its best grade over all spans.
 */

export type Grade = 0 | 1 | 2;

/** Relevance of chunks to one gold span. Chunks not in the map have grade 0. */
export type SpanRelevance = ReadonlyMap<string, Grade>;

export interface QuestionRelevance {
  /** One entry per evidence span, in golden-set order. */
  spans: readonly SpanRelevance[];
}

export const PARTIAL_COVERAGE = 0.3;

/** Grade of a chunk [cs, ce) for a span [ss, se) in the same unit. */
export function gradeChunkForSpan(
  chunk: { charStart: number; charEnd: number },
  span: { charStart: number; charEnd: number },
): Grade {
  const spanLength = span.charEnd - span.charStart;
  if (spanLength <= 0) return 0;
  const overlap = Math.min(chunk.charEnd, span.charEnd) - Math.max(chunk.charStart, span.charStart);
  if (overlap <= 0) return 0;
  if (chunk.charStart <= span.charStart && chunk.charEnd >= span.charEnd) return 2;
  return overlap / spanLength >= PARTIAL_COVERAGE ? 1 : 0;
}

/** Best grade of a chunk over all spans of the question. */
export function questionGrade(rel: QuestionRelevance, chunkId: string): Grade {
  let best: Grade = 0;
  for (const span of rel.spans) {
    const g = span.get(chunkId) ?? 0;
    if (g > best) best = g;
  }
  return best;
}

/** Share of gold spans covered (grade ≥ 1) by at least one of the top k chunks. */
export function recallAtK(ranked: readonly string[], rel: QuestionRelevance, k: number): number {
  if (rel.spans.length === 0) throw new Error('recall is undefined without gold spans');
  const top = ranked.slice(0, k);
  const covered = rel.spans.filter((span) => top.some((id) => (span.get(id) ?? 0) >= 1));
  return covered.length / rel.spans.length;
}

/** Reciprocal rank of the first relevant chunk within the top k, 0 if none. */
export function mrrAtK(ranked: readonly string[], rel: QuestionRelevance, k: number): number {
  const index = ranked.slice(0, k).findIndex((id) => questionGrade(rel, id) >= 1);
  return index === -1 ? 0 : 1 / (index + 1);
}

/** 1 if the top chunk is relevant. */
export function hitAt1(ranked: readonly string[], rel: QuestionRelevance): number {
  const first = ranked[0];
  return first !== undefined && questionGrade(rel, first) >= 1 ? 1 : 0;
}

/**
 * nDCG@k with exponential gain (2^grade − 1). The ideal ranking is built from every
 * chunk that has a grade for any span, so a system cannot score 1 by retrieving only
 * partial matches when a full match exists.
 */
export function ndcgAtK(ranked: readonly string[], rel: QuestionRelevance, k: number): number {
  const gain = (g: number) => 2 ** g - 1;
  const discount = (i: number) => 1 / Math.log2(i + 2);

  const dcg = ranked
    .slice(0, k)
    .reduce((sum, id, i) => sum + gain(questionGrade(rel, id)) * discount(i), 0);

  const allGraded = new Set(rel.spans.flatMap((s) => [...s.keys()]));
  const ideal = [...allGraded]
    .map((id) => questionGrade(rel, id))
    .filter((g) => g > 0)
    .sort((a, b) => b - a)
    .slice(0, k);
  const idcg = ideal.reduce<number>((sum, g, i) => sum + gain(g) * discount(i), 0);
  if (idcg === 0) throw new Error('nDCG is undefined: no chunk is relevant to any span');
  return dcg / idcg;
}

export interface RankingScores {
  recall_at_5: number;
  recall_at_10: number;
  mrr_at_10: number;
  ndcg_at_10: number;
  hit_at_1: number;
}

export function rankingScores(ranked: readonly string[], rel: QuestionRelevance): RankingScores {
  return {
    recall_at_5: recallAtK(ranked, rel, 5),
    recall_at_10: recallAtK(ranked, rel, 10),
    mrr_at_10: mrrAtK(ranked, rel, 10),
    ndcg_at_10: ndcgAtK(ranked, rel, 10),
    hit_at_1: hitAt1(ranked, rel),
  };
}
