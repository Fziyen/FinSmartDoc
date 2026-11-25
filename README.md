# FinSmartDoc

Ask questions about business documents (invoices, contracts, technical documents,
reports) in **Finnish, English or Swedish**, and get answers with **citations** that point to the
source document and its page (PDF), section and paragraphs (DOCX), or sheet and rows
(XLSX, CSV). Clicking a citation
opens the source text with the cited passage highlighted. The interface is available in
English, Finnish and Swedish.

A portfolio project built like a production system: TypeScript end to end, one
PostgreSQL for everything, tested retrieval, and decisions written down as ADRs.

## How it works

```mermaid
flowchart LR
  subgraph Browser
    W[Next.js page<br/>upload · ask · cite]
  end
  W -- /api/* --> A[Fastify API]
  A -- original file --> S[(S3 / RustFS)]
  A -- documents, query_logs --> P[(PostgreSQL 18<br/>pgvector + FTS + pg-boss)]
  A -- enqueue --> P
  P -- ingest job --> K[Worker]
  K -- read file --> S
  K -- parse · chunk · embed --> P
  A -. retrieve + generate .-> C{{packages/core}}
  K -. ingest pipeline .-> C
  C -. embeddings .-> V[Voyage]
  C -. answers .-> L[Claude Haiku 5.5<br/>or the user's local model]
```

**Ingestion (worker):** the PDF is extracted page by page with pdf.js; the DOCX is split
into sections at headings with mammoth; each XLSX sheet (read-excel-file) or CSV
(csv-parse) becomes one unit whose rows repeat the column labels
([ADR 0011](docs/adr/0011-spreadsheets-as-sheet-units.md)) → normalized text →
structure-aware chunks that never cross a page/section/sheet, each with exact character
offsets and its own detected
language → embeddings → one transaction replaces everything derived from the document.

**Answering (API):** hybrid retrieval in one SQL statement (pgvector cosine similarity +
Postgres full-text search with the chunk's `finnish`/`english`/`swedish` config, merged with
reciprocal rank fusion, access-filtered inside the query) → Claude answers from numbered
excerpts as structured JSON → the server validates every citation against the
retrieved chunks → the query is logged with per-stage timings and token usage.

Documents ingested before Swedish support (migration 0006) keep the `simple` config
until they are uploaded again.

Design decisions and their trade-offs: [docs/adr](docs/adr/README.md).
Plan and schema: [docs/PLAN.md](docs/PLAN.md). Conventions: [AGENTS.md](AGENTS.md).

## Quick start

Requirements: Node 24, pnpm, Docker.

```bash
pnpm install
```

```bash
cp .env.example .env
```

```bash
docker compose up -d
```

```bash
pnpm db:migrate
```

```bash
pnpm dev
```

Open http://localhost:3000 for the landing page, or go straight to the app at
http://localhost:3000/app (it asks you to sign in first). Upload a PDF, DOCX, XLSX or CSV and ask a
question.
Sample documents in all three languages are in
[packages/core/test/fixtures](packages/core/test/fixtures).

### Choosing providers

Set these in `.env`:

| Mode               | Settings                                                                    | Cost                                                       |
| ------------------ | --------------------------------------------------------------------------- | ---------------------------------------------------------- |
| **Default**        | `ANTHROPIC_API_KEY`, `VOYAGE_API_KEY`                                       | Claude Haiku 5.5: about $0.0005 per question               |
| **Local LLM**      | Start LM Studio (or Ollama), then pick it in the chat's _Local AI settings_ | Free; runs on the visitor's own machine, any model         |
| **No keys at all** | `LLM_PROVIDER=fake`, `EMBEDDING_PROVIDER=fake`                              | Free; deterministic stand-ins, good for UI demos and tests |

Changing the embedding provider or model means re-uploading documents: retrieval uses
only vectors produced by the current model.

## Commands

| Command                                        | What it does                                                                 |
| ---------------------------------------------- | ---------------------------------------------------------------------------- |
| `pnpm dev`                                     | API (:4000), worker and web (:3000) in watch mode                            |
| `pnpm test`                                    | All Vitest suites; DB and S3 tests start containers (Docker required)        |
| `pnpm smoke`                                   | End-to-end check against a running stack: upload, ingest, ask, open citation |
| `pnpm typecheck` / `pnpm lint` / `pnpm format` | Type checking, ESLint + Prettier                                             |
| `pnpm db:migrate` / `pnpm db:generate`         | Apply / generate Drizzle migrations                                          |
| `pnpm fixtures`                                | Regenerate the Finnish/English test documents                                |

Local services: Postgres `localhost:5432`, S3 API `localhost:9000`, RustFS console
`localhost:9001` (credentials in `.env`). All settings: [docs/CONFIGURATION.md](docs/CONFIGURATION.md).

## Deploying

`compose.prod.yaml` runs the whole stack on one server behind Caddy (automatic HTTPS),
built from the `Dockerfile`. The API refuses to start in production with unsafe
settings. Step-by-step guide, backups and variations (managed S3 or Postgres, other
platforms): [docs/DEPLOY.md](docs/DEPLOY.md).

For a free demo with no server, the API and web app also deploy to Vercel, with Neon
Postgres and Vercel Blob: [docs/DEPLOY-VERCEL.md](docs/DEPLOY-VERCEL.md) (ADR 0012).

## API

| Method | Path             |                                                                                           |
| ------ | ---------------- | ----------------------------------------------------------------------------------------- |
| `POST` | `/documents`     | Multipart `file` (PDF/DOCX/XLSX/CSV, ≤ 25 MB). Type detected from bytes; duplicates → 409 |
| `GET`  | `/documents`     | Documents the user can read, with status                                                  |
| `GET`  | `/documents/:id` | Status (`queued` → `processing` → `ready` / `failed`), counts, error                      |
| `POST` | `/query`         | `{ question, topK?, documentIds? }` → `{ answer, found, citations[], timings }`           |
| `GET`  | `/chunks/:id`    | A cited chunk with the full text of its page or section                                   |
| `GET`  | `/health`        | Postgres and S3 reachability                                                              |

Every route except `/health` and `/auth/*` needs a signed-in session (an `HttpOnly`
`__Host-fsd_session` cookie), and state-changing requests must send an `Origin` listed
in `APP_ORIGINS`. Open the web app and create an account, or from a shell:

```bash
curl -s -c jar -H 'origin: http://localhost:3000' -H 'content-type: application/json' \
  -d '{"email":"you@example.test","displayName":"You","password":"a long passphrase here"}' \
  localhost:4000/auth/signup
curl -s -b jar -H 'origin: http://localhost:3000' -H 'content-type: application/json' \
  -d '{"question":"Mikä on laskun eräpäivä?"}' localhost:4000/query
```

| Method | Path               |                                                                 |
| ------ | ------------------ | --------------------------------------------------------------- |
| `POST` | `/auth/signup`     | `{ email, displayName, password }` → session cookie, `{ user }` |
| `POST` | `/auth/login`      | `{ email, password }` → new session cookie, `{ user }`          |
| `POST` | `/auth/logout`     | Ends this session and clears the cookie                         |
| `POST` | `/auth/logout-all` | Ends every session of the user                                  |
| `GET`  | `/auth/me`         | The signed-in user and session expiry                           |

`POST /query` answers with the metered cloud model. Local answers take three steps so the
user's own model can generate them: `POST /query/local/prepare` (retrieval + prompt),
the browser calls LM Studio / Ollama / any OpenAI-compatible server, then
`POST /query/local/:id/complete` validates the output and its citations
([ADR 0010](docs/adr/0010-local-models-run-in-the-browser.md)). The cloud model is metered (per account,
per IP and per server per day); see [ADR 0009](docs/adr/0009-demo-mode-guests-and-cloud-quotas.md).
Load the shared sample documents with `pnpm demo:seed`.

How it is secured (Argon2id, hashed session tokens, CSRF, lockout, rate limits, headers)
and the accepted risks: [ADR 0008](docs/adr/0008-password-auth-and-server-side-sessions.md).

## Repository layout

```
apps/
  api/      Fastify: upload, documents, query, citation source, health
  worker/   pg-boss consumer running the ingest pipeline
  web/      Next.js App Router + Tailwind single page
packages/
  core/     parsing, chunking, language detection, embeddings, retrieval, generation
            (no HTTP server or framework dependencies; retrieval is a plain function)
  db/       Drizzle schema, SQL migrations, Testcontainers helper
  storage/  thin S3 wrapper
docs/       PLAN.md and ADRs
scripts/    fixture generator, smoke test
```

## Testing

- **Parsers and chunker** are tested against generated fixture documents in all three
  languages: page numbers, heading paths, Finnish characters, line-end hyphens, and the
  invariant `unit.text.slice(charStart, charEnd) === chunk.content`.
- **Retrieval** is tested against a real pgvector database (Testcontainers) seeded
  through the real ingest path: Finnish, English and Swedish stemming, owner/ACL/group access
  filtering, RRF scores, deterministic ordering.
- **API, ingest and answer pipelines** run against Postgres with fake providers. No test
  calls a paid API.
- `pnpm smoke` checks a running stack end to end.

## Roadmap

1. ✅ Scaffold and core pipeline
2. Evaluation harness: golden dataset, recall@k, MRR, nDCG, faithfulness judge, citation
   accuracy, abstention, latency, CI regression gate
3. Retrieval quality experiments (reranking, chunking)
4. Authentication and document-level permissions
5. Conversation history
6. Admin dashboard and usage analytics
7. CI/CD and cloud deployment

Known limitations of phase 1: no OCR (scanned pages are skipped with a warning), no
streaming answers, no reranking, and the development user header instead of real auth.
