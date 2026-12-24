# Configuration reference

Every setting is an environment variable, parsed once with zod in each app's
`src/env.ts`. Only a few must be set (see `.env.example` for development and
`.env.production.example` for a server, `.env.vercel.example` for Vercel); everything below is optional and shows its
default.

## Required

| Variable | Used by | Notes |
|---|---|---|
| `DATABASE_URL` | api, worker | Postgres with pgvector |
| `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | api, worker | With `STORAGE_PROVIDER=s3` (the default) |
| `BLOB_READ_WRITE_TOKEN` | api | With `STORAGE_PROVIDER=vercel-blob`; set by Vercel when a Blob store is connected |
| `VOYAGE_API_KEY` | api, worker | Unless `EMBEDDING_PROVIDER=fake` |
| `AUTH_ENCRYPTION_KEY` | api | Required in production; 2FA is off without it |

## General

| Variable | Default | |
|---|---|---|
| `NODE_ENV` | `development` | `production` turns on the startup safety checks |
| `LOG_LEVEL` | `info` | `trace` … `fatal` |
| `API_HOST` / `API_PORT` | `127.0.0.1` / `4000` | |
| `API_INTERNAL_URL` | `http://127.0.0.1:4000` | Where Next proxies `/api/*`; read at **build** time |
| `MAX_UPLOAD_BYTES` | `26214400` (25 MB) | Read by the API and the Next build |
| `TRUST_PROXY` | `loopback` | Fastify `trustProxy`, for the client IP in rate limits |
| `WORKER_CONCURRENCY` | `2` | Documents processed in parallel |
| `DATABASE_POOL_MAX` | `10` | API connections per instance; use about 3 on serverless |
| `INGEST_MODE` | `worker` | `inline`: the API processes uploads itself, with no worker (Vercel, ADR 0012) |
| `CRON_SECRET` | none | Enables `/internal/cron` (daily maintenance on serverless, which also loads missing demo samples when guest accounts are on); required with `INGEST_MODE=inline` in production |

## Storage

| Variable | Default | |
|---|---|---|
| `STORAGE_PROVIDER` | `s3` | `vercel-blob`: a private Vercel Blob store; browsers then upload directly |
| `S3_ENDPOINT` | AWS | Set for RustFS, MinIO, R2 … |
| `S3_REGION` | `us-east-1` | |
| `S3_FORCE_PATH_STYLE` | `true` | `false` for AWS S3 |

## Authentication (ADR 0008)

| Variable | Default | |
|---|---|---|
| `APP_ORIGINS` | `http://localhost:3000` | Comma-separated; CSRF Origin allowlist |
| `AUTH_COOKIE_SECURE` | `true` | `false` only for plain-HTTP hosts other than localhost |
| `AUTH_SIGNUP_ENABLED` | `true` | |
| `SESSION_IDLE_HOURS` / `SESSION_ABSOLUTE_DAYS` | `12` / `7` | |
| `AUTH_LOCKOUT_THRESHOLD` / `AUTH_LOCKOUT_MINUTES` | `5` / `15` | |
| `RATE_LIMIT_PER_MINUTE` | `300` | Per IP, all requests |
| `LOGIN_RATE_LIMIT_PER_MINUTE` | `10` | |
| `SIGNUP_RATE_LIMIT_PER_HOUR` | `10` | |
| `QUERY_RATE_LIMIT_PER_MINUTE` | `20` | |

## Demo mode and cloud quotas (ADR 0009)

| Variable | Default | |
|---|---|---|
| `GUEST_ENABLED` | `true` | "Try it without an account" |
| `GUEST_TTL_HOURS` | `24` | |
| `GUEST_MAX_ACTIVE` | `200` | |
| `GUEST_RATE_LIMIT_PER_HOUR` | `5` | Guest accounts per IP |
| `GUEST_CLOUD_PER_DAY` / `MEMBER_CLOUD_PER_DAY` | `5` / `25` | Cloud answers per account per UTC day |
| `GUEST_MAX_DOCUMENTS` / `MEMBER_MAX_DOCUMENTS` | `3` / `50` | |
| `GUEST_MAX_UPLOAD_MB` | `5` | |
| `GUEST_UPLOADS_PER_DAY` / `MEMBER_UPLOADS_PER_DAY` | `5` / `30` | |
| `CLOUD_PER_IP_PER_DAY` | `40` | |
| `CLOUD_PER_USER_PER_MINUTE` | `3` | |
| `CLOUD_GLOBAL_PER_DAY` | `300` | Server-wide stop |
| `CLOUD_GLOBAL_TOKENS_PER_DAY` | `1500000` | Server-wide stop (under $1/day on Haiku 5.5) |
| `CLOUD_MAX_TOP_K` | `6` | Passages sent to the cloud model |

## Models

| Variable | Default | |
|---|---|---|
| `LLM_PROVIDER` | `anthropic` | `fake` for offline canned answers |
| `LLM_MODEL` | `claude-haiku-5-5` | |
| `LLM_EFFORT` | `low` | |
| `LLM_MAX_TOKENS` | `4096` | |
| `ANTHROPIC_API_KEY` | – | Cloud tier is off without it |
| `EMBEDDING_PROVIDER` | `voyage` | `fake` for offline hashing |
| `EMBEDDING_MODEL` | `voyage-4` | |
| `EMBEDDING_DIMENSIONS` | `1024` | Must match the `vector(N)` column |
| `EMBEDDING_BATCH_SIZE` | `128` | |

Local models are chosen by each user in the browser (ADR 0010); the server has no
setting for them.

## Chunking and retrieval

| Variable | Default |
|---|---|
| `CHUNK_TARGET_CHARS` / `CHUNK_MAX_CHARS` | `1200` / `1800` |
| `CHUNK_OVERLAP_CHARS` / `CHUNK_MIN_CHARS` | `200` / `200` |
| `CHUNK_CONTEXT_HEADER` | `true` |
| `RETRIEVAL_TOP_K` / `RETRIEVAL_CANDIDATES` / `RETRIEVAL_RRF_K` | `8` / `40` / `60` |

## Evaluation harness (packages/eval)

| Variable | Default |
|---|---|
| `OLLAMA_HOST` | `http://127.0.0.1:11434` |
| `OLLAMA_NUM_CTX` | `8192` |
| `EVAL_LLM_MODEL` / `EVAL_JUDGE_MODEL` | `qwen3.5:4b` |

## Local Docker infrastructure (docker-compose.yml)

`POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT`, `S3_PORT` and
`S3_CONSOLE_PORT` default to the values in `.env.example` and only need setting if
those ports are taken.
