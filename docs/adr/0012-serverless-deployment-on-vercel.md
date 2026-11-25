# 0012. Serverless deployment on Vercel, next to the Docker deployment

Status: Accepted (2026-11-25)

## Context

The only way to run FinSmartDoc in production today is the single-server Docker
deployment (`compose.prod.yaml`, docs/DEPLOY.md): Caddy, web, API, a worker that is
always on, Postgres and RustFS on one Linux machine. For a portfolio demo that means
renting and patching a server.

The project owner wants to host the demo on Vercel's free Hobby plan, with no AWS
account and no server. The demo is non-commercial, which the Hobby plan requires.

Vercel limits that shape the design (checked against Vercel's docs, November 2026):

- Functions run per request. Hobby: at most **300 s** per invocation, 2 GB memory.
- Request and response bodies are capped at **4.5 MB** (streamed responses excepted).
  The 20 MiB beta needs a Pro-plan memory size.
- Hobby cron jobs run at most **once a day**, and only to the hour (±59 min).
- Vercel Queues exist, but in beta, configured through `experimentalTriggers`.
- Vercel Blob (private stores supported): 1 GB storage, 2,000 uploads and 10 GB
  transfer a month on Hobby. Over the limit, access is blocked rather than billed.
  Browsers can upload straight to Blob ("client uploads").
- Fastify deploys as a single Vercel Function with no configuration.

Postgres comes from Neon through the Vercel Marketplace. Its free plan has pgvector with
HNSW, 1 GB storage and 100 compute-hours a month per project. The `finnish`, `english`
and `swedish` text search configurations are standard Postgres, so retrieval is unchanged.

## Decision

Add a second deployment target, **Vercel + Neon + Vercel Blob**, and keep the Docker
one. Each difference sits behind an interface that already exists, so `packages/core`
and the retrieval SQL do not change.

1. **Two Vercel projects from the monorepo.** `apps/web` (Next.js) and `apps/api`
   (Fastify as one function). The web project keeps its `/api/*` rewrite, pointed at the
   API project's URL, so the browser still talks to one origin: cookies, CSRF and the
   CSP stay as they are.

2. **The queue stays in Postgres, and nothing runs all the time.** pg-boss already
   supports a producer that fetches and completes jobs by hand (`fetch`, `complete`,
   `fail`, `supervise`). On Vercel the API enqueues the ingest job as today, then
   processes it in the same function after responding, with `waitUntil`. Failed jobs
   come back with pg-boss's own retry and backoff, and the next "kick" picks them up:
   the document list the web app polls while anything is processing triggers one.
   The daily cron runs pg-boss maintenance and drains anything left. This keeps ADR 0001
   (Postgres holds the queue) and the same retry rules in both deployments. It also
   avoids depending on a beta product that has no local development story.
   The Docker deployment keeps the always-on worker.

3. **Storage gets a second implementation.** `ObjectStorage` (put, get, delete, ping)
   gets a Vercel Blob implementation in a private store, next to the S3 one.
   `STORAGE_PROVIDER=s3|vercel-blob` picks it.

4. **Uploads go straight from the browser to Blob** on Vercel, because of the 4.5 MB
   body cap. The API issues the upload token after the usual auth, quota and type
   checks. The browser then calls the API to register the document. The API reads the
   blob back to hash, sniff and size-check it (the same checks as today), and deletes
   it if any check fails. Vercel's `onUploadCompleted` callback is not used: it cannot
   reach localhost, and an explicit register call is easier to test. Docker keeps the
   multipart upload.

5. **Timers become cron plus opportunistic cleanup.** Pruning sessions, guests and old
   events runs from a daily Vercel Cron job (protected by `CRON_SECRET`). The landing
   page promises that guests are deleted after 24 hours, and a daily job alone could
   take up to about 49 hours. So expired guests are also pruned in the background
   whenever a new guest account is created.

6. **Large documents are bounded, not split into resumable steps.** Ingestion of a demo
   document takes seconds, and 300 s is ample. The Vercel settings set
   `MAX_UPLOAD_BYTES` to 10 MB, and a run that hits the time limit fails cleanly through pg-boss's
   expiry/retry. Splitting ingestion into resumable steps is left for when it is needed.

7. **Migrations run from the developer's machine** (`pnpm db:migrate` with Neon's
   direct, unpooled URL), never inside a function at startup. Functions connect through
   Neon's pooled URL with a small `pg` pool.

## Consequences

- Hosting the demo costs nothing and needs no server. Neon scales to zero, so the
  first query after idle time is slower.
- Two deployment targets to keep working. Interfaces with two implementations and a
  shared test suite for each (storage contract tests, queue tests) keep this
  manageable. CI should type-check and test both paths.
- The free tiers are small (1 GB database, 1 GB files). Plenty for a demo, and demo
  mode's quotas (ADR 0009) already bound what guests can upload.
- AGENTS.md "hard constraints" change. pg-boss stays. S3 storage, the worker app and
  Docker Compose become the self-hosted and local-development path. The Vercel path
  adds Vercel Blob.
- New dependencies: `@vercel/blob` and `@vercel/functions` (`waitUntil`). Versions are
  checked when they are added.

## Implementation steps

Each step is one or more commits that pass typecheck and tests.

1. **Storage:** Vercel Blob `ObjectStorage` and `STORAGE_PROVIDER`, plus a shared
   contract test for both implementations (Blob tested against a fake).
2. **Queue:** an in-process "drain" in the API (fetch one job, ingest, complete or
   fail), reusing the worker's ingest handler. `INGEST_MODE=worker|inline`. Tests with
   Testcontainers.
3. **Maintenance:** a `/internal/cron` route (pruning, pg-boss supervise, drain) behind
   `CRON_SECRET`, plus pruning guests in the background when a guest account is created.
4. **Uploads:** token and register endpoints, and the web upload flow. The client
   learns which flow to use from whether the token endpoint exists (404 means
   multipart). Tests for every rejected-file path. The original-file route streams,
   because non-streamed serverless responses are capped at 4.5 MB as well.
5. **Vercel wiring:** a Fastify entry for Vercel, `vercel.json` for both projects
   (cron, function duration), the database pool size for serverless, and
   `productionProblems` rules for the new variables.
6. **Docs:** a Vercel section in docs/DEPLOY.md (Marketplace setup, environment
   variables, first migration, seeding the demo), docs/CONFIGURATION.md, AGENTS.md, and
   this ADR marked Accepted.
7. **Check against a real Vercel preview deployment.** The project owner creates the
   Vercel, Neon and Blob resources; signing up and accepting terms is theirs to do.

## Notes from the first deployment

Running `vercel build` locally (Vercel CLI 66.6, `@vercel/fastify` 27, `@vercel/node` 32)
turned up four problems that local type checks and tests did not catch:

- **Type errors fail the build.** The Fastify builder type-checks, and its module
  resolution ignores ESM conditions, so `@anthropic-ai/sdk` and zod get their CommonJS
  types. The fixes: a named `{ Anthropic }` import, and the sign-up email checked with
  `.regex(z.regexes.email)` instead of `.pipe(z.email())`.
- **Entry detection** takes the first candidate file that imports from `'fastify'`, which
  was `src/server.ts`. `src/index.ts` now imports a type from `'fastify'`.
- **Workspace packages.** Vercel compiles each `.ts` it ships to `.js` but leaves
  `package.json` as it is, so `exports: "./src/index.ts"` pointed at a missing file.
  `core`, `db` and `storage` now have a `src/entry.js` runtime entry.
- **pdf.js** imports its worker by a runtime path that file tracing can't follow.
  `parsing/pdf.ts` imports the worker module statically, which registers it.

`apps/api/test/vercel-build.test.ts` checks the first two layout rules. The bundled
function was then run against Postgres and S3: sign-up, PDF, DOCX and XLSX ingestion,
the file route and the cron route all worked.
