import { sql, type SQL } from '@finsmartdoc/db';
import { canReadDocument, toUuidArray } from '../access.js';
import type { TsConfigName } from '../language/detect.js';
import type { UserContext } from '../user-context.js';

export interface HybridSearchParams {
  queryText: string;
  queryVector: readonly number[];
  embeddingModel: string;
  user: UserContext;
  documentIds: readonly string[] | null;
  candidates: number;
  rrfK: number;
  topK: number;
}

const TS_CONFIGS: readonly TsConfigName[] = ['finnish', 'english', 'swedish', 'simple'];

/**
 * One SQL statement for hybrid retrieval (design rules 2 and 4):
 *
 *  allowed  documents the user may read (access filter lives here, inside SQL)
 *  vec      top-N chunks by cosine distance for the current embedding model
 *  fts      top-N chunks by full-text rank. One indexable branch per text search
 *           config, because query and document must be stemmed with the same config
 *  fused    reciprocal rank fusion: score = Σ 1 / (k + rank)
 *
 * Full-text uses OR semantics: websearch_to_tsquery ANDs every word, which is far
 * too strict for natural-language questions, so its '&' operators become '|'.
 * ts_rank_cd still prefers chunks that match more of the terms.
 */
export function hybridSearchSql(p: HybridSearchParams): SQL {
  const vector = `[${p.queryVector.join(',')}]`;
  const docFilter =
    p.documentIds && p.documentIds.length > 0
      ? sql`AND documents.id = ANY(${toUuidArray(p.documentIds)})`
      : sql``;

  const ftsBranches = sql.join(
    TS_CONFIGS.map((config) => ftsBranch(config, p.queryText)),
    sql` UNION ALL `,
  );

  return sql`
    WITH allowed AS (
      SELECT documents.id FROM documents
      WHERE documents.status = 'ready' AND ${canReadDocument(p.user)} ${docFilter}
    ),
    vec_raw AS (
      SELECT c.id, (e.embedding <=> ${vector}::vector) AS distance
      FROM chunk_embeddings e
      JOIN chunks c ON c.id = e.chunk_id
      WHERE e.model = ${p.embeddingModel}
        AND c.document_id IN (SELECT id FROM allowed)
      ORDER BY e.embedding <=> ${vector}::vector
      LIMIT ${p.candidates}
    ),
    vec AS (
      SELECT id, distance, row_number() OVER (ORDER BY distance, id) AS r FROM vec_raw
    ),
    fts_raw AS (
      SELECT id, rank FROM (${ftsBranches}) branches
      ORDER BY rank DESC, id
      LIMIT ${p.candidates}
    ),
    fts AS (
      SELECT id, rank, row_number() OVER (ORDER BY rank DESC, id) AS r FROM fts_raw
    ),
    fused AS (
      SELECT
        COALESCE(v.id, f.id) AS id,
        COALESCE(1.0 / (${p.rrfK} + v.r), 0) + COALESCE(1.0 / (${p.rrfK} + f.r), 0) AS score,
        v.r AS vector_rank,
        f.r AS text_rank,
        v.distance
      FROM vec v
      FULL OUTER JOIN fts f ON f.id = v.id
    )
    SELECT
      fused.id AS "chunkId",
      fused.score::float8 AS "score",
      fused.vector_rank::int AS "vectorRank",
      fused.text_rank::int AS "textRank",
      fused.distance::float8 AS "vectorDistance",
      c.document_id AS "documentId",
      d.title AS "documentTitle",
      d.filename AS "filename",
      c.unit_id AS "unitId",
      u.heading_path AS "headingPath",
      c.chunk_index AS "chunkIndex",
      c.page_number AS "pageNumber",
      c.section_heading AS "sectionHeading",
      c.paragraph_start AS "paragraphStart",
      c.paragraph_end AS "paragraphEnd",
      c.sheet_name AS "sheetName",
      c.row_start AS "rowStart",
      c.row_end AS "rowEnd",
      c.char_start AS "charStart",
      c.char_end AS "charEnd",
      c.language AS "language",
      c.content AS "content"
    FROM fused
    JOIN chunks c ON c.id = fused.id
    JOIN documents d ON d.id = c.document_id
    JOIN document_units u ON u.id = c.unit_id
    -- Equal RRF scores are common (rank 1 + rank 2 = rank 2 + rank 1). Break ties by
    -- the best single-branch rank, then vector closeness, then document position,
    -- so results are deterministic.
    ORDER BY
      fused.score DESC,
      LEAST(fused.vector_rank, fused.text_rank) ASC,
      fused.distance ASC NULLS LAST,
      c.document_id,
      c.chunk_index
    LIMIT ${p.topK}
  `;
}

function ftsBranch(config: TsConfigName, queryText: string): SQL {
  // `config` comes from a fixed allow-list, so sql.raw is safe here.
  const cfg = sql.raw(`'${config}'::regconfig`);
  return sql`
    SELECT c.id, ts_rank_cd(c.content_tsv, q.tsq) AS rank
    FROM chunks c,
      LATERAL (
        SELECT replace(websearch_to_tsquery(${cfg}, ${queryText})::text, ' & ', ' | ')::tsquery AS tsq
      ) q
    WHERE c.ts_config = ${cfg}
      AND c.content_tsv @@ q.tsq
      AND c.document_id IN (SELECT id FROM allowed)
  `;
}
