# 0003: Hybrid retrieval with reciprocal rank fusion

**Status:** Accepted (phase 1)

## Context
Business documents mix prose with exact identifiers (invoice numbers, amounts, dates,
clause names). Embeddings handle paraphrase and cross-language questions; keyword search
handles exact terms. Finnish is heavily inflected ("lasku", "laskun", "laskusta"), so
keyword search needs stemming in the right language.

## Decision
`retrieve(deps, query, user, options)` in `packages/core` runs one SQL statement:
1. top-N chunks by cosine distance, using the current embedding model's vectors only,
2. top-N chunks by `ts_rank_cd`, one indexable branch per text search config, because
   query and document must be stemmed with the same config,
3. **reciprocal rank fusion**: score = Σ 1 / (k + rank), with k = 60.

Details that came out of testing:
- `websearch_to_tsquery` ANDs every word, which almost never matches a question, so its
  `&` operators become `|`. Ranking still favours chunks that match more terms.
- Equal RRF scores are common, so ties are broken by the best single-branch rank, then
  vector distance, then position. Without this, results were non-deterministic.

## Consequences
- RRF needs no score calibration between the two very different rankers.
- The function depends only on its arguments (a DB handle and an embedder), so the
  phase 2 evaluation harness can import it directly.
- Each ranked chunk carries `vectorRank`, `textRank` and `score`, which are logged per
  query for later analysis.
- Reranking is deliberately left for phase 3, where its effect can be measured.
