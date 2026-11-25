# AGENTS.md

Guidance for anyone, human or AI, working in this repository. Read this first, then
`docs/PLAN.md` for the current phase and the reasoning behind each decision.

## What this is
FinSmartDoc is a document Q&A platform. Users upload PDF, DOCX, XLSX and CSV business documents in
Finnish, English or Swedish and ask questions. Answers cite the source document and the page
(PDF), section and paragraph range (DOCX), or sheet and row range (XLSX, CSV). This is a portfolio project, so
engineering quality, tests and decisions you can explain matter as much as features.

## Hard constraints
- **TypeScript only**, `strict` mode. No Python anywhere, including scripts and tooling.
- **pnpm monorepo**:
  - `apps/web`: Next.js (App Router) + Tailwind
  - `apps/api`: Fastify
  - `apps/worker`: ingestion jobs (pg-boss consumer)
  - `packages/core`: parsing, chunking, language detection, embeddings, retrieval,
    generation. **No HTTP server or framework dependencies** (no Fastify, no Next).
    Provider SDK clients are allowed.
  - `packages/db`: Drizzle schema, migrations, client factory
  - `packages/storage`: S3 wrapper
- **PostgreSQL + pgvector holds everything**: relational data, vectors, full-text search
  and the job queue (pg-boss). No Redis and no separate vector database.
- **Two deployment targets** (ADR 0012): Docker Compose on one server (the worker app
  processes jobs), and Vercel (`INGEST_MODE=inline`: the API processes jobs after
  responding; `/internal/cron` does maintenance). Keep both working.
- **Object storage behind `ObjectStorage`** in `packages/storage`: S3-compatible
  (RustFS locally; only the plain S3 API) or a private Vercel Blob store
  (`STORAGE_PROVIDER`).
- **Docker Compose** for local infrastructure and the self-hosted deployment.
- **Providers sit behind interfaces** in `packages/core` (`LlmProvider`,
  `EmbeddingProvider`). Model names come from env vars. Defaults: LLM Anthropic
  `claude-haiku-5-5`; embeddings Voyage `voyage-4` at 1024 dimensions.
- **Check current docs and versions** before adding or upgrading a dependency. Don't
  rely on memory.

## Design rules (non-negotiable)
1. **Every chunk stores** `document_id`, page number (PDF), character offsets
   (`char_start`, `char_end` into its unit's text) and `language`. PDFs are extracted
   page by page with pdf.js. DOCX is parsed with mammoth and cited by section heading
   plus paragraph index, because DOCX has no reliable page numbers. Each XLSX sheet
   (read-excel-file) or CSV (csv-parse) is one unit; every data row is one line that
   repeats the column labels, and chunks are cited by sheet name and spreadsheet row range
   (ADR 0011).
   Invariant: `unit.text.slice(char_start, char_end) === chunk.content`.
2. **Hybrid retrieval**: pgvector cosine similarity plus Postgres full-text search with
   the `finnish`, `english` or `swedish` text search config of each chunk (`simple`
   otherwise),
   merged with reciprocal rank fusion.
3. **Retrieval is a pure function** in `packages/core`:
   `retrieve(deps, query, userContext, opts)` → ranked chunks. Its dependencies (DB
   handle, embedder) are injected. It must never import from `apps/*` or read
   `process.env`. The eval harness imports it directly.
4. **Access filtering happens inside the retrieval SQL** (`owner_id` / `acl_principals`
   on `documents`), never as a post-filter in application code.
5. **The answer prompt cites chunks by id** and **must say the answer was not found**
   when the retrieved context doesn't support one. The server validates every citation
   against the retrieved set.
6. **Log per-stage timings and token usage.** Ingestion (parse, chunk, embed) goes to
   `ingestion_runs`. Every query (embed, retrieve, generate, tokens) goes to
   `query_logs`.

## Conventions
- **Modules**: ESM everywhere (`"type": "module"`). Internal packages export TS source:
  `types` is `./src/index.ts`, and the runtime entry is `./src/entry.js`, a one-line
  re-export of `./index.js`. tsx and Vitest resolve it to `index.ts`; Vercel ships
  compiled `.js` and never rewrites `package.json` (ADR 0012).
- **tsconfig**: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `verbatimModuleSyntax`. No `any` (lint-enforced). Use `unknown` and narrow it.
- **Config**: each app parses its env once with zod in `src/env.ts` and passes typed
  config down. Library code never reads `process.env`.
- **Dependency injection**: functions take a `deps` object (db, providers, storage,
  clock). No module-level singletons in `packages/core`.
- **Errors**: throw typed errors (`class DocumentNotFoundError extends AppError`).
  The API maps them to HTTP status codes in one error handler. Never swallow errors.
- **Drizzle imports**: import `sql`, `eq`, `and`, … from `@finsmartdoc/db`, never from
  `drizzle-orm` directly. A second installed copy of drizzle-orm makes SQL objects
  type-incompatible (it happened once, through an optional peer dependency).
- **SQL**: Drizzle for CRUD. Hand-written SQL through Drizzle's `sql` tag for retrieval
  and other hot paths. Always use parameters, never string concatenation.
- **Migrations**: change `packages/db/src/schema.ts`, then run `pnpm db:generate`,
  **review the generated SQL**, and commit it. Never edit an applied migration.
  Custom SQL (extensions, generated columns, HNSW/GIN indexes) goes in custom
  migrations.
- **Naming**: files `kebab-case.ts`; types `PascalCase`; functions and variables
  `camelCase`; DB tables and columns `snake_case`.
- **Offline dev**: `EMBEDDING_PROVIDER=fake` and `LLM_PROVIDER=fake` run everything without
  API keys. Local models run on the user's machine and are called from the browser
  (`packages/local-ai`: LM Studio default, Ollama, any OpenAI-compatible server).
- **Tests**: next to the package in `test/` and named `*.test.ts`. Tests never call
  paid APIs; use `FakeEmbeddingProvider` and `FakeLlmProvider`. DB tests use
  Testcontainers (Docker must be running). Fixtures are generated by
  `scripts/make-fixtures.ts` and contain only invented content.
- **Interface text**: every user-visible string in `apps/web` lives in `apps/web/lib/i18n`
  (`en.ts` is the source; `fi.ts` and `sv.ts` are typed against it, so a missing
  translation fails the type check). Never hard-code UI text in components.
- **Logging**: pino, structured. Never log document contents, API keys or full
  prompts at `info` level.
- **Secrets**: only in `.env` / `.env.production` (gitignored). `.env.example` and
  `.env.production.example` list what must be set; every variable and its default is
  documented in `docs/CONFIGURATION.md`. New variables go there too.

## Commands
```bash
pnpm install
docker compose up -d          # postgres+pgvector :5432, rustfs S3 :9000, console :9001
cp .env.example .env          # then add ANTHROPIC_API_KEY and VOYAGE_API_KEY
pnpm db:migrate               # apply migrations
pnpm dev                      # api + worker + web in parallel
pnpm dev:api | dev:worker | dev:web
pnpm test                     # all Vitest suites (needs Docker for DB tests)
pnpm test --project @finsmartdoc/core   # one Vitest project
pnpm typecheck                # tsc --noEmit in every package
pnpm lint                     # eslint + prettier --check
pnpm format                   # prettier --write
pnpm db:generate              # drizzle-kit generate after schema changes
pnpm db:studio                # drizzle-kit studio
pnpm fixtures                 # regenerate test fixtures
pnpm smoke                    # end-to-end check against a running stack
pnpm demo:seed                # load the shared sample documents (demo mode)
pnpm eval:validate            # check the eval corpus + golden set
pnpm eval:review              # regenerate packages/eval/golden/REVIEW.md
pnpm eval:corpus              # render corpus YAML sources to PDF/DOCX
pnpm eval:embed               # fill the Voyage embedding cache (needs VOYAGE_API_KEY; --rpm/--tpm)
pnpm eval:retrieval           # retrieval suite on cached vectors (--embedder fake works without a cache)
pnpm eval:answer --pilot      # answer suite + judge on local Ollama (EVAL_LLM_MODEL / EVAL_JUDGE_MODEL)
pnpm eval:judge-check         # known-negative checks for the judge
pnpm eval:calibrate           # agreement between your labels and the judge
```

## Git workflow
- Small commits with clear messages in Conventional Commits style:
  `feat(core): add PDF page parser`, `test(core): …`, `chore: …`, `docs: …`.
- Every commit must pass `pnpm typecheck` and the tests it touches.
- Stop and check in with the project owner at the end of each milestone (see
  `docs/PLAN.md` §11).

## Roadmap (context only: do not build ahead)
1. Scaffold and core pipeline ✅ (done)
2. Evaluation harness ← **next**: golden dataset, recall@k, MRR, nDCG, faithfulness judge,
   citation accuracy, abstention, latency, CI regression gate
3. Retrieval quality experiments (reranking, chunking)
4. Auth and document-level permissions (milestones A and B done: password accounts,
   sessions and optional TOTP, ADR 0008; demo mode, ADR 0009; next: OIDC)
5. Conversation history
6. Admin dashboard and usage analytics
7. CI/CD and cloud deployment (single-server Docker deployment, docs/DEPLOY.md, and
   Vercel, docs/DEPLOY-VERCEL.md, done; next: CI)
