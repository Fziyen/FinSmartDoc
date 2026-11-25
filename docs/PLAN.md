# FinSmartDoc: Plan

Status: **Phase 1 complete** (approved and built 2026-11-16). Versions checked on 2026-11-16.
Decisions made during the build are recorded in [docs/adr](adr/README.md).

FinSmartDoc is a document intelligence platform. Employees upload business documents
(invoices, contracts, technical documents, reports) in Finnish, English or Swedish, ask
questions, and get answers whose citations point to a source document and a page or
section.

---

## 1. Decisions

| Area | Decision | Why |
|---|---|---|
| Language | TypeScript 6.0 (strict). No Python. | TS 7.0.2 (native port) is out, but `typescript-eslint` currently supports `<6.1.0`. Move to 7 once the lint toolchain supports it. |
| Runtime | Node 24 LTS | Meets the engine requirements of pg-boss 12 (≥22.12), pdfjs-dist 6 (≥22.13) and Vitest 5. |
| Monorepo | pnpm workspaces | Required. No Turborepo yet: `pnpm -r` is enough at this size. |
| LLM | Anthropic **Claude Haiku 5.5** (`claude-haiku-5-5`) via `@anthropic-ai/sdk` | Your choice: cheapest and fastest. The phase 2 eval will compare it with Sonnet 5.5 and Opus 5.5 on faithfulness and abstention. `LLM_MODEL` env var. |
| Local LLM (optional) | **Ollama**, `qwen3:4b` by default (`LLM_PROVIDER=ollama`) | Free, offline demo option added in milestone 6. Same prompt and schema as Claude; Ollama constrains output to the JSON schema. Small models follow citation rules less reliably, and the server-side citation checks catch that. |
| Embeddings | **Voyage `voyage-4`**, 1024 dimensions, `input_type` set to `document` or `query` | Multilingual, 32K context, output size selectable. `voyage-4-large` is a drop-in comparison (same embedding space). `EMBEDDING_MODEL` and `EMBEDDING_DIMENSIONS` env vars. |
| Database | PostgreSQL 18 + pgvector 0.8.7 (`pgvector/pgvector:0.8.7-pg18-trixie`) | One database holds relational data, vectors, full-text search and the job queue. |
| Queue | pg-boss 12 | Postgres-backed queue, so no Redis. |
| ORM / migrations | Drizzle ORM 0.45 (stable) + drizzle-kit 0.31 | Typed schema with SQL-first migrations. The 1.0 line is still beta. Retrieval uses hand-written SQL through Drizzle's `sql` tag. |
| DB driver | `pg` 8 + `pgvector` (npm) | pg-boss already depends on `pg`, so using it everywhere keeps one driver. |
| Object storage | S3 API through `@aws-sdk/client-s3`. **RustFS** (`rustfs/rustfs:1.0.6`) locally | MinIO CE was archived upstream and its official image is gone. RustFS is S3-compatible and Apache-2.0, and the code works against any S3 provider. |
| API | Fastify 5 + `fastify-type-provider-zod` + `@fastify/multipart` | Request and response schemas are validated by zod and typed end to end. |
| Web | Next.js 16 (App Router), React 19, Tailwind 4 | Required. Next rewrites `/api/*` to the Fastify server, so CORS isn't needed in development. |
| Validation | zod 4 | Used for env parsing, API schemas and LLM output parsing. |
| Tests | Vitest 5 + Testcontainers 12 (Postgres) | Retrieval tests run against a real pgvector database. |
| Logging | pino 10 (Fastify's built-in logger) | Structured JSON logs. |

### Provider interfaces (`packages/core`)

```ts
interface EmbeddingProvider {
  readonly model: string;          // e.g. "voyage-4"
  readonly dimensions: number;     // must equal EMBEDDING_DIMENSIONS
  embedDocuments(texts: string[]): Promise<EmbeddingResult>;
  embedQuery(text: string): Promise<EmbeddingResult>;
}
interface EmbeddingResult { vectors: number[][]; usage: { tokens: number } }

interface LlmProvider {
  readonly model: string;
  generateAnswer(input: AnswerPromptInput): Promise<LlmAnswerResult>;
}
interface LlmAnswerResult {
  answer: StructuredAnswer;        // validated with zod
  usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number };
  stopReason: string;
}
```

Implementations: `VoyageEmbeddingProvider`, `AnthropicLlmProvider`, and for tests a
`FakeEmbeddingProvider` (deterministic hashed bag-of-words, so no network calls) and a
`FakeLlmProvider`. Providers are chosen by factory functions that read env vars. Core
code never reads `process.env` directly; config objects are passed in.

---

## 2. Repository structure

```
finsmartdoc/
├── AGENTS.md
├── README.md
├── docker-compose.yml          # postgres (pgvector) + rustfs + bucket init
├── .env.example
├── .nvmrc                      # 24
├── package.json                # root scripts, packageManager pin
├── pnpm-workspace.yaml
├── tsconfig.base.json          # strict, noUncheckedIndexedAccess, exactOptionalPropertyTypes
├── eslint.config.js
├── vitest.workspace.ts
├── docs/
│   ├── PLAN.md
│   └── adr/                    # one short ADR per significant decision
├── apps/
│   ├── api/                    # Fastify
│   │   └── src/
│   │       ├── server.ts       # buildServer(deps) – testable without listening
│   │       ├── main.ts
│   │       ├── env.ts
│   │       ├── auth/dev-user.ts  # resolves UserContext (stub until phase 4)
│   │       └── routes/{documents,query,chunks,health}.ts
│   ├── worker/                 # pg-boss consumer
│   │   └── src/{main.ts,env.ts,jobs/ingest-document.ts}
│   └── web/                    # Next.js
│       └── app/{page.tsx,components/…}
├── packages/
│   ├── core/                   # no HTTP server / framework deps
│   │   └── src/
│   │       ├── parsing/{pdf.ts,docx.ts,sheet.ts,normalize.ts,types.ts}
│   │       ├── language/detect.ts
│   │       ├── chunking/{chunker.ts,sentences.ts}
│   │       ├── embedding/{provider.ts,voyage.ts,fake.ts}
│   │       ├── retrieval/{retrieve.ts,sql.ts,rrf.ts}
│   │       ├── generation/{provider.ts,anthropic.ts,prompt.ts,citations.ts}
│   │       ├── pipeline/{ingest.ts,answer.ts}   # orchestrate stages + timings
│   │       └── timing.ts
│   │   └── test/{fixtures/,…}
│   ├── db/                     # Drizzle schema, migrations, client factory
│   │   └── src/{schema.ts,client.ts,custom-types.ts}  drizzle/  (generated SQL)
│   └── storage/                # thin S3 wrapper (put/get/presign) – see note
└── scripts/
    └── make-fixtures.ts        # regenerates test PDF/DOCX/XLSX/CSV fixtures
```

**One addition to your package list:** `packages/storage`. The worker and the API both
need S3. That code makes HTTP calls, so it doesn't belong in `core`, and it has nothing
to do with `db`. It will stay around 60 lines.

**Internal packages are TS-source packages:** `exports` points to `src/index.ts`. The
API and the worker run with `tsx`, and Next uses `transpilePackages`. This avoids a
build step for each package in phase 1. Production builds come in phase 7.
For Vercel (ADR 0012) `core`, `db` and `storage` have a runtime entry, `src/entry.js`,
that re-exports `./index.js`. Vercel compiles each `.ts` it ships to `.js`, and in
development tsx and Vitest resolve `./index.js` to `index.ts`.

---

## 3. Database schema

All IDs are `uuid` (`gen_random_uuid()`), and all timestamps are `timestamptz`.

### `documents`
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| owner_id | text not null | the uploading user. Indexed |
| acl_principals | text[] not null default '{}' | extra users or groups allowed to read. GIN index. Filled in phase 4 |
| title | text not null | defaults to the filename |
| filename | text not null | |
| mime_type | text not null | `application/pdf` or the DOCX mime type |
| size_bytes | bigint not null | |
| sha256 | text not null | unique per `(owner_id, sha256)`, so the same owner can't upload the same file twice |
| storage_key | text not null | S3 object key |
| status | enum `document_status` | `queued` → `processing` → `ready` \| `failed` |
| error | text null | |
| language | text null | dominant language of the document (`fi`, `en`, `sv`, `other`) |
| page_count | int null | PDF only |
| created_at / updated_at / processed_at | timestamptz | |

### `document_units`: the citable source text
A **unit** is a PDF page, a DOCX section or a spreadsheet sheet (XLSX sheet or CSV file, see ADR 0011). Units hold the normalized text that all
offsets refer to. Because of this, clicking a citation can show the exact source text
and highlight the cited passage.

| column | type | notes |
|---|---|---|
| id | uuid PK | |
| document_id | uuid FK → documents (cascade) | |
| kind | enum `unit_kind` | `page` \| `section` |
| ordinal | int | 0-based order in the document. Unique per `(document_id, ordinal)` |
| page_number | int null | 1-based. PDF only |
| heading_path | text[] null | DOCX only, e.g. `{'3 Maksuehdot','3.2 Viivästyskorko'}` |
| text | text not null | normalized text |
| paragraph_offsets | int[] null | DOCX: start offset of each paragraph in `text`; sheets: of each row line |
| sheet_name | text null | XLSX sheet name (null for CSV) |
| sheet_columns | text[] null | sheets: column labels (header row, or A, B, …) |
| row_numbers | int[] null | sheets: 1-based spreadsheet row number of each row line |
| sheet_cells | jsonb null | sheets: cell values per row line, for the table viewer |

### `chunks`
| column | type | notes |
|---|---|---|
| id | uuid PK | |
| document_id | uuid FK (cascade) | indexed |
| unit_id | uuid FK → document_units (cascade) | |
| chunk_index | int | order in the document |
| page_number | int null | copied from the unit (PDF) |
| section_heading | text null | last element of `heading_path` (DOCX) |
| paragraph_start / paragraph_end | int null | DOCX paragraph index range (inclusive), relative to the section |
| sheet_name / row_start / row_end | text / int null | sheets: sheet name and spreadsheet row range (inclusive) |
| char_start / char_end | int not null | offsets into `document_units.text`, half-open interval |
| language | text not null | `fi` \| `en` \| `sv` \| `other` |
| ts_config | regconfig not null | `finnish` \| `english` \| `swedish` \| `simple` |
| content | text not null | |
| token_estimate | int not null | |
| content_tsv | tsvector **generated always as** `to_tsvector(ts_config, content)` stored | GIN index |

`ts_config` is a real `regconfig` column rather than text. `to_tsvector(regconfig, text)`
is immutable, which generated columns require. Casting text to `regconfig` is not
immutable.

### `chunk_embeddings`
| column | type | notes |
|---|---|---|
| chunk_id | uuid FK (cascade) | |
| model | text | e.g. `voyage-4` |
| embedding | vector(1024) | |
| created_at | timestamptz | |
| PK | (chunk_id, model) | |

HNSW index on `embedding vector_cosine_ops`. Queries filter `model = $current` and set
`hnsw.iterative_scan = relaxed_order` so filtered ANN still returns k rows.

Embeddings get their own table instead of a column on `chunks`, so the same chunks can
be embedded by several models side by side for benchmarking (phases 2 and 3) without
re-ingesting. The dimension is fixed at 1024 because HNSW needs a fixed-size column.
All current candidates (voyage-4 family, OpenAI text-embedding-3, Cohere embed-v4) can
output 1024 dimensions.

### `ingestion_runs`
One row per worker attempt: `id, document_id, status, parse_ms, chunk_ms, embed_ms,
total_ms, unit_count, chunk_count, embedding_model, embedding_tokens, error, started_at,
finished_at`.

### `query_logs`
One row per `/query`: `id, user_id, question, query_language, top_k, embedding_model,
llm_model, embed_ms, retrieve_ms, generate_ms, total_ms, embedding_tokens,
input_tokens, output_tokens, cache_read_tokens, retrieved (jsonb: [{chunkId, rank,
vectorRank, textRank, score}]), answer (text), citations (jsonb), abstained (bool),
error, created_at`.

> **Rule 6 interpretation.** "Parse" is an ingestion stage, so parse, chunk and embed
> timings go in `ingestion_runs`. Query-time embed, retrieve and generate timings plus
> token usage go in `query_logs`. Phase 2 can then read both tables directly.

pg-boss creates and manages its own `pgboss` schema. Drizzle doesn't touch it.

---

## 4. Ingestion pipeline

```
POST /documents (multipart)
  → sha256, size/mime check → put to S3 → insert documents(status=queued)
  → boss.send('ingest-document', { documentId })
worker:
  → status=processing → get from S3
  → parse (pdf.js | mammoth) → Unit[]          [parse_ms]
  → language per chunk → chunk → Chunk[]       [chunk_ms]
  → embed in batches (≤128 texts/request)       [embed_ms, tokens]
  → single transaction: delete old units/chunks/embeddings for doc, insert new
  → status=ready (or failed + error) → ingestion_runs row
```

Each job is idempotent: a retry replaces everything derived from the document in one
transaction. pg-boss handles retries with backoff (3 attempts).

### PDF parsing (`pdfjs-dist` 6, legacy Node build)
- One unit per page, using `getTextContent()`. Items are joined in content-stream order.
  `hasEOL` and a large vertical gap between items become a newline, and a large
  horizontal gap becomes a space.
- Normalization: Unicode NFC, ligatures (ﬁ ﬂ) expanded, line-end soft hyphens removed,
  repeated whitespace collapsed. Paragraph breaks are kept as `\n\n`. A word broken by a
  hyphen at the end of a line is joined only when the next line starts lowercase. This
  is conservative because Finnish compounds use real hyphens (`EU-maa`).
- A page with no extractable text (a scan) produces an empty unit and a warning. The
  document fails only if every page is empty. OCR is out of scope for phase 1.

### DOCX parsing (`mammoth` 1.13)
- `convertToHtml` with a style map that keeps headings h1–h6. The HTML is walked as a
  flat block list using a small HTML tokenizer (no DOM library).
- A new **section unit** starts at every heading. `heading_path` tracks the heading
  stack. Content before the first heading becomes a section with an empty path,
  displayed as the document title.
- Paragraphs, list items and table rows (cells joined with ` | `) count as paragraphs
  for `paragraph_offsets`.
- Citation label: *“3.2 Viivästyskorko, ¶ 2–4”*.

---

## 5. Chunking strategy

Goals: precise citations, chunk sizes that suit both languages, and settings that are
easy to tune in phase 3.

1. **Chunks never cross a unit boundary.** A PDF chunk belongs to exactly one page and
   a DOCX chunk to exactly one section, so every citation points to one location.
2. **Recursive splitting by structure.** Paragraphs (`\n\n`) are tried first, then
   sentences, then (as a last resort) a hard split at whitespace. Sentences are split
   with the built-in `Intl.Segmenter(locale, { granularity: 'sentence' })` using `fi` or
   `en`, so there's no extra dependency.
3. **Size limits are in characters.** Defaults: target **1,200** characters, max
   **1,800**, overlap **≈200** characters (snapped to the nearest sentence boundary), min
   **200**. A small tail is merged into the previous chunk. Characters are used instead
   of tokens because Finnish packs more tokens per word: agglutination makes words long,
   and tokenizers split them into more pieces. Character limits behave the same across
   languages and need no tokenizer. `token_estimate` is stored for monitoring.
4. **Contextual header (embedding input only).** Each chunk's embedding input gets a
   prefix like `Document: <title> · Section: <heading>` or `· Page 3`. The stored
   `content` and offsets stay unchanged. This helps short chunks such as invoice line
   items match questions that name the document. It is a single flag
   (`CHUNK_CONTEXT_HEADER`) so phase 3 can measure it.
5. **Language is detected per chunk** (`eld`, n-gram detector, offline). The result maps
   to `fi` → `finnish`, `en` → `english`, and anything else (or low confidence) → the
   document's dominant language, falling back to `simple`. Detecting per chunk handles
   mixed documents, such as an English contract with a Finnish appendix.
6. **Offsets are exact:** `unit.text.slice(char_start, char_end) === chunk.content`.
   Tests check this property.

All parameters live in a `ChunkingOptions` object (defaults in code, overrides via env),
and `chunker.ts` is a pure function `(units, options) => ChunkDraft[]`.

---

## 6. Retrieval

```ts
retrieve(
  deps: { db: Db; embedder: EmbeddingProvider },
  query: string,
  user: UserContext,            // { userId: string; principals: string[] }
  opts?: { topK?: number; candidates?: number; rrfK?: number; documentIds?: string[] },
): Promise<RetrievalResult>      // { chunks: RankedChunk[]; timings; usage }
```

The function only depends on what is passed in (database handle and embedder). It
doesn't import Fastify or read env vars. The phase 2 eval harness will call it directly.

One SQL statement (CTEs). Access filtering is part of every branch:

```sql
WITH allowed AS (
  SELECT id FROM documents
  WHERE status = 'ready'
    AND (owner_id = $user OR acl_principals && $principals::text[])
    AND ($doc_ids::uuid[] IS NULL OR id = ANY($doc_ids))
),
vec AS (
  SELECT c.id, row_number() OVER (ORDER BY e.embedding <=> $qvec) AS r
  FROM chunk_embeddings e JOIN chunks c ON c.id = e.chunk_id
  WHERE e.model = $model AND c.document_id IN (SELECT id FROM allowed)
  ORDER BY e.embedding <=> $qvec LIMIT $candidates
),
fts AS (  -- one indexable branch per config; UNION ALL
  SELECT id, row_number() OVER (ORDER BY rank DESC) AS r FROM (
    SELECT c.id, ts_rank_cd(c.content_tsv, q) AS rank
    FROM chunks c, websearch_to_tsquery('finnish', $q) q
    WHERE c.ts_config = 'finnish'::regconfig AND c.content_tsv @@ q
      AND c.document_id IN (SELECT id FROM allowed)
    UNION ALL … 'english' … UNION ALL … 'swedish' … UNION ALL … 'simple' …
  ) s ORDER BY rank DESC LIMIT $candidates
)
SELECT id, SUM(1.0 / ($rrf_k + r)) AS score, … FROM (vec ∪ fts) GROUP BY id
ORDER BY score DESC LIMIT $top_k;
```

- Defaults: `candidates = 40` per branch, `rrfK = 60`, `topK = 8`.
- Each full-text branch only matches chunks that use the same config, because
  stemming has to agree between query and document. Cross-language matches (an English
  question about a Finnish document) come from the vector branch, since voyage-4 is
  multilingual. The query is parsed with each config, so the language detector doesn't
  have to guess right on short questions.
- Full-text search uses **OR semantics**. `websearch_to_tsquery` ANDs every word, which
  almost never matches a natural-language question, so its `&` operators become `|`.
  `ts_rank_cd` still ranks chunks that match more of the terms higher.
- **Ties are broken deterministically.** Equal RRF scores are common (rank 1 + rank 2
  = rank 2 + rank 1). Ties go to the best single-branch rank, then the smaller vector
  distance, then position in the document.
- The result includes `vectorRank`, `textRank` and `score` for each chunk. These are
  logged and later used by the eval.

---

## 7. Answer generation

- **Prompt**: the system prompt (fixed, so it can be cached) holds the rules. The user
  turn holds `<context>` with each chunk as
  `<chunk id="C3" doc="…" location="p. 4">…</chunk>` followed by the question.
  Short aliases (`C1…Cn`) map to chunk UUIDs on the server. Short IDs are easier for
  the model to copy correctly and reduce cost.
- **Rules**: answer only from the context; cite every claim with `[C#]`; answer in the
  question's language; if the context doesn't support an answer, set `found: false`
  and say so in the user's language ("Vastausta ei löytynyt annetuista asiakirjoista." /
  "The answer was not found in the provided documents.").
- **Structured output** (`output_config.format`, JSON schema), validated with zod:
  `{ found: boolean, answer: string, citations: [{ chunk: "C3", quote: string }] }`.
  The server then:
  - drops citations to unknown aliases,
  - checks that each `quote` actually appears in the chunk (whitespace-normalized
    substring). If it doesn't, the citation falls back to the chunk's opening snippet
    and is flagged `quoteVerified: false`,
  - returns document title, page or section label, snippet and offsets.
- **Short-circuit**: if retrieval returns no chunks, the endpoint abstains without
  calling the LLM (and logs it as abstained).
- **Model settings**: `claude-haiku-5-5`, adaptive thinking with `LLM_EFFORT`
  (default `low`; Haiku 5.5's API default is `medium`, so it is always set
  explicitly), `max_tokens` 4096. I'll confirm during the build that Haiku 5.5
  supports structured outputs. If it doesn't, the fallback is a strict tool definition
  with `tool_choice: auto` plus a zod-validated parse. A `refusal` stop reason is
  handled explicitly (Haiku 5.5 has no server-side fallback) and returned as an error,
  not an empty answer.

---

## 8. API (phase 1)

| Method | Path | Notes |
|---|---|---|
| GET | `/health` | DB + S3 reachability |
| POST | `/documents` | multipart `file`; PDF/DOCX/XLSX/CSV; `MAX_UPLOAD_BYTES` (default 25 MB). 201 `{ id, status }` (409 for an existing upload) |
| GET | `/documents` | user's documents with status |
| GET | `/documents/:id` | status, error, counts |
| GET | `/chunks/:id` | chunk + its unit text + offsets (for the citation viewer) |
| POST | `/query` | `{ question, topK?, documentIds? }` → `{ answer, found, citations[], queryId, timings }` |

**Auth stub** (phase 1–3): `resolveUserContext(request)` read an `x-user-id` header and
fell back to `DEV_USER_ID`. Phase 4 replaced it with session cookies and
`requireUser(request)`; see ADR 0008.

## 9. Web (phase 1)
One page with three areas: an upload area plus a document list that polls status until
documents are ready; a question box with the answer, where `[C#]` markers are clickable;
and a side panel that loads `/chunks/:id` and shows the unit text with the cited passage
highlighted and scrolled into view. Plain Tailwind, no component library.

---

## 10. Testing
- **Fixtures**: `scripts/make-fixtures.ts` generates small deterministic documents with
  invented content, so no real company data is used. Planned set:
  `lasku_fi.pdf` (2-page Finnish invoice), `contract_en.pdf` (3-page English contract),
  `sopimus_fi.docx` (Finnish contract with nested headings and a table),
  `tech_spec_en.docx`, and `mixed_en_fi.pdf`. The generated files are committed, so
  tests don't depend on the generator. Generator dev dependencies: `docx` and `pdf-lib`.
- **Parser tests**: page count, page numbers, Finnish characters (ä ö å) intact, heading
  paths, paragraph indices, line-end hyphen joining, ligatures.
- **Chunker tests**: no chunk crosses a unit, the offset property holds, size limits
  are respected, overlap snaps to sentences, per-chunk language detection.
- **Retrieval tests**: a Testcontainers pgvector container runs the migrations and is
  seeded through the real ingest path with `FakeEmbeddingProvider`. Tests check access
  filtering (another user's document never appears), the Finnish stemmed match (`laskun`
  finds `lasku`), RRF merging and the `documentIds` filter.
- **API tests**: `buildServer()` with `inject()`, run against the same container, using
  fake providers.
- No test calls a paid API. An optional `pnpm smoke` script runs one real query
  end to end.

---

## 11. Phase 1 milestones (each ends with a check-in)

1. **Scaffold**: workspace, tsconfig, lint, Vitest, docker-compose (Postgres + RustFS +
   bucket init), `.env.example`, packages wired up, `pnpm typecheck` passes.
2. **Schema**: Drizzle schema, first migration (with the pgvector extension, generated
   column and indexes), DB client, storage package.
3. **Parsing + chunking**: fixtures, PDF/DOCX parsers, language detection, chunker, tests.
4. **Ingestion**: provider interfaces + Voyage + fakes, ingest pipeline, worker, upload
   and status endpoints.
5. **Retrieval + generation**: retrieval SQL + tests against the seeded database, prompt,
   Anthropic provider, citation validation, `/query`, query logging.
6. **Web**: upload, ask, citation panel.
7. **Wrap-up**: README with run instructions, ADRs, end-to-end smoke check.

---

## 12. Dependency list (versions checked 2026-11-16)

| Package | Version | Where |
|---|---|---|
| typescript | 6.0.3 | root |
| @types/node | 26.x (match Node 24 types where needed) | root |
| eslint / typescript-eslint / prettier | 10.15 / 8.72 / 3.10 | root |
| vitest | 5.1 | root + packages |
| tsx | 4.23 | api, worker, scripts |
| zod | 4.6 | core, api, worker |
| next / react / react-dom | 16.4 / 19.3 / 19.3 | web |
| tailwindcss / @tailwindcss/postcss | 4.3 | web |
| fastify | 5.12 | api |
| @fastify/multipart / @fastify/cors | 10.1 / 11.4 | api |
| fastify-type-provider-zod | 7.0 | api |
| pino-pretty | 13.2 (dev) | api, worker |
| drizzle-orm / drizzle-kit | 0.45.4 / 0.31.11 | db |
| pg / @types/pg | 8.23 | db |
| pgvector | 0.3.1 | db, core |
| pg-boss | 12.38 | api (send), worker (work) |
| pdfjs-dist | 6.5 | core |
| mammoth | 1.13 | core |
| eld | 2.1 | core |
| @anthropic-ai/sdk | 1.8 | core |
| voyageai | 0.6 | core |
| @aws-sdk/client-s3 / s3-request-presigner | 3.11xx | storage |
| @testcontainers/postgresql | 12.2 | db/core tests |
| docx / pdf-lib | 9.15 / 1.17 (dev) | scripts (fixtures only) |

Docker images: `pgvector/pgvector:0.8.7-pg18-trixie`, `rustfs/rustfs:1.0.6`.

---

## 13. Out of scope for phase 1
OCR, reranking, real auth, conversation history, streaming answers, admin UI,
deployment. See the roadmap in AGENTS.md.
