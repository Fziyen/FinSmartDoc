# Deploying to Vercel

A serverless deployment with no server to run: two Vercel projects from this
repository, a Neon Postgres database and a private Vercel Blob store, all set up from
Vercel's dashboard. The reasoning and trade-offs are in
[ADR 0012](adr/0012-serverless-deployment-on-vercel.md). The single-server Docker
deployment ([DEPLOY.md](DEPLOY.md)) still works and is unchanged.

```
Browser ─▶ web project (Next.js) ──/api/* rewrite──▶ api project (Fastify, one function)
   │                                                    ├─▶ Neon Postgres + pgvector
   └──── uploads straight to ───────────────────────▶ Vercel Blob (private)
                                Vercel Cron, daily ──▶ /internal/cron
```

How it differs from the Docker deployment:

| | Docker | Vercel |
|---|---|---|
| Ingestion | The worker app, always on | The API, right after each upload (`INGEST_MODE=inline`) |
| Retries and leftovers | The worker | The next document list poll, and the daily cron |
| Files | S3 (RustFS) | Vercel Blob; the browser uploads directly |
| Cleanup (sessions, guests, old records) | Every 15 minutes | Daily cron; expired guests also when a new guest arrives |
| Upload limit | 25 MB | 10 MB (functions stop after 300 s on Hobby) |

The Hobby plan is free and for non-commercial use only. Its limits are small but
enough for a demo: Neon's free plan has 1 GB of database storage, and Blob has 1 GB of
files and 2,000 uploads a month. Blob blocks access, rather than charging, when a limit
is reached. Demo mode's quotas (ADR 0009) already bound what guests can upload.

## 1. Create the projects

You need a Vercel account and this repository on GitHub, GitLab or Bitbucket.

1. **API project.** In Vercel, choose *Add New → Project* and import the repository.
   Set **Root Directory** to `apps/api`. Vercel detects Fastify and uses
   `src/index.ts` as the function (it is the first candidate that imports `fastify`). Leave "Include files outside the root directory in
   the Build Step" on (the default), because the API imports `packages/*`. Don't
   deploy yet.
2. **Web project.** Import the same repository again, with **Root Directory**
   `apps/web`. Vercel detects Next.js.
3. **Database.** In the API project, open *Storage → Create Database → Neon* (Vercel
   Marketplace) and connect it to the API project. This sets `DATABASE_URL` (pooled)
   and `DATABASE_URL_UNPOOLED`.
4. **Files.** In the API project, open *Storage → Create → Blob*, choose **private**
   access, and connect it. This sets `BLOB_READ_WRITE_TOKEN`.

## 2. Environment variables

[`.env.vercel.example`](../.env.vercel.example) lists every value for both projects.
In short:

- **API project:** `NODE_ENV=production`, `STORAGE_PROVIDER=vercel-blob`,
  `INGEST_MODE=inline`, `DATABASE_POOL_MAX=3`, `TRUST_PROXY=true`,
  `MAX_UPLOAD_BYTES=10485760`, `APP_ORIGINS` (the web project's URL), `CRON_SECRET`
  (`openssl rand -hex 32`), `AUTH_ENCRYPTION_KEY` (`openssl rand -base64 32`),
  `VOYAGE_API_KEY`, and optionally `ANTHROPIC_API_KEY`.
- **Web project:** `API_INTERNAL_URL` (the API project's URL) and
  `MAX_UPLOAD_BYTES=10485760`. Both are read when the site is built, so redeploy the
  web project after changing them.

The API refuses to start with unsafe or incomplete production settings. For example,
it won't start with inline ingestion but no `CRON_SECRET`, or with Blob storage but no
token. The refusal is in the function logs.

## 3. Prepare the database

Run the migrations once from your own machine, against the **unpooled** URL (Vercel
shows it under the database's *.env.local* tab). Never run them from a function at
startup.

```bash
DATABASE_URL='<DATABASE_URL_UNPOOLED>' pnpm db:migrate
```

Run this again after every update that adds a migration, before deploying it.

## 4. Deploy

Deploy the API project, then the web project. Open the web project's URL. The landing
page, sign-up, guest access and uploads should all work.

The daily cron (`apps/api/vercel.json`, around 03:00 UTC, give or take an hour on Hobby)
runs only on production deployments.

## 5. Load the sample documents (demo mode)

With guest accounts on, the daily cron loads any missing sample documents itself, using
the deployment's own keys. It also retries samples that failed. The first load sends them
to Voyage for embedding once, a few thousand tokens.

To load them right after the first deploy, open the API project's *Schedules → Cron
Jobs* in Vercel and choose *Run* in the menu next to `/internal/cron`. Its log line "sample
documents processed" lists the files; a file that failed has its own log line.

You can also run the seed script from your machine. It needs the deployment's settings,
so put them in a local `.env.vercel` (gitignored) with the unpooled database URL, and run:

```bash
pnpm --filter @finsmartdoc/api exec tsx --env-file=../../.env.vercel src/cli/seed-demo.ts
```

## 6. Check after the first deploy

These depend on how Vercel runs things, and can only be confirmed on a real deployment:

- [ ] Upload a PDF over 4.5 MB: it goes straight to Blob (in the browser's network
      tab, a request to `vercel.com/api/blob`) and is ready within seconds.
- [ ] Preview that PDF: the original file streams through the API.
- [ ] Sign in, sign out, and sign in again: the session cookie passes through the
      `/api` rewrite.
- [ ] Function logs: the IP in "document uploaded" and sign-in records is a visitor
      IP, not a Vercel address. Otherwise rate limits would group every visitor
      together; change `TRUST_PROXY`.
- [ ] The next day: the cron run appears in the API project's logs ("maintenance
      finished").

## Updating

Push to the production branch, and both projects build. If the update has a new
migration, run `pnpm db:migrate` against the unpooled URL first.

## If something goes wrong

- **A document stays "Queued":** keep the documents page open; its polling picks
  waiting jobs up within about 15 seconds. A job interrupted by the 300-second limit is
  retried after its 15-minute expiry.
- **Too many database connections:** lower `DATABASE_POOL_MAX`. If pg-boss misbehaves
  behind Neon's pooler, point `DATABASE_URL` at the unpooled URL. Fluid compute reuses
  instances, so few connections are open at once.
- **Uploads fail with a CSP error:** the web project must be built on Vercel. The
  Blob API is allowed only when `VERCEL=1` at build time.
