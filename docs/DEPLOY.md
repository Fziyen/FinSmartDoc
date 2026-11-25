# Deploying FinSmartDoc

> For a serverless deployment with no server (Vercel, Neon and Vercel Blob), see
> [DEPLOY-VERCEL.md](DEPLOY-VERCEL.md).

The production setup runs the whole stack on one Linux server with Docker Compose:

```
Internet ─▶ Caddy :443 (HTTPS) ─▶ web (Next.js :3000) ─▶ api (Fastify :4000) ─▶ Postgres + pgvector
                                                                              └▶ S3 storage (RustFS)
                                          worker (ingestion) ─────────────────┘
```

Only Caddy is reachable from outside. It gets and renews a Let's Encrypt certificate by
itself. The API, database and storage listen only on the private Docker network.

Files involved:

| File | Purpose |
|---|---|
| `Dockerfile` | Two images: `server` (API, worker, migrations, demo seed) and `web` |
| `compose.prod.yaml` | The production stack |
| `deploy/Caddyfile` | HTTPS and the reverse proxy |
| `.env.production.example` | The settings to fill in |

## 1. What you need

- **A Linux server** with at least 2 vCPU, 4 GB RAM and 40 GB of disk. A Hetzner CX22,
  DigitalOcean or Lightsail 4 GB droplet, or any VPS works. Ingestion parses PDFs in
  the worker, which is the heaviest part.
- **Docker Engine 25 or newer** with the Compose plugin
  (`curl -fsSL https://get.docker.com | sh`).
- **A domain name.** Create an `A` record (and `AAAA` for IPv6) pointing at the
  server, for example `docs.example.com`, before the first start: Caddy needs it to get
  the certificate.
- **API keys:** Voyage AI (required, for search embeddings) and optionally Anthropic
  (the cloud answer model). In the Anthropic Console, also set a monthly spend limit on
  the key. The app's own daily limits are a second line of defence, not the only one.

Open ports 80 and 443 (TCP, and UDP 443 for HTTP/3) in the server's firewall. Keep SSH
restricted, and don't open 3000, 4000, 5432 or 9000.

## 2. First deployment

On the server:

```bash
git clone <your repository URL> finsmartdoc
```

```bash
cd finsmartdoc
```

```bash
cp .env.production.example .env.production
```

```bash
chmod 600 .env.production
```

Fill in `.env.production`. Generate each secret separately:

```bash
openssl rand -hex 24        # POSTGRES_PASSWORD, and again for S3_SECRET_KEY
```

```bash
openssl rand -base64 32     # AUTH_ENCRYPTION_KEY
```

Then build and start everything:

```bash
docker compose -f compose.prod.yaml --env-file .env.production up -d --build
```

The first build takes a few minutes. Compose then starts the services in order:
1. Postgres and storage.
2. The bucket is created.
3. Migrations run.
4. The API and worker start.
5. The web server starts.
6. Caddy starts.

Check that everything is up:

```bash
docker compose -f compose.prod.yaml --env-file .env.production ps
```

Open `https://<your domain>`. To load the shared sample documents for the
"Try it without an account" button:

```bash
docker compose -f compose.prod.yaml --env-file .env.production run --rm api node --import tsx src/cli/seed-demo.ts
```

**Tip:** to avoid typing the flags, add this to your shell profile on the server:

```bash
alias fsd='docker compose -f compose.prod.yaml --env-file .env.production'
```

The rest of this guide uses that alias.

## 3. Startup safety checks

With `NODE_ENV=production` (set by the compose file), the API and worker refuse to start
if the configuration is unsafe. The log lists each problem:

- `AUTH_ENCRYPTION_KEY` is missing.
- `APP_ORIGINS` is not HTTPS.
- Session cookies are not marked Secure.
- The development database password or S3 secret is still in use.
- Fake embeddings or a fake model are configured.

```bash
fsd logs api
```

## 4. Updating

```bash
git pull
```

```bash
fsd up -d --build
```

Migrations run automatically before the new API starts. Sessions are stored in the
database, so users stay signed in across deploys. Expect a few seconds of downtime
while the containers restart. Removing that would need a second instance and a
rolling deploy, which a single server doesn't provide.

## 5. Backups

All state lives in two Docker volumes: `postgres-data` (accounts, documents' text,
vectors, logs) and `s3-data` (the original files). Back up both regularly and store the
copies off the server.

Database dump (the database is consistent while running):

```bash
fsd exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > finsmartdoc-$(date +%F).dump
```

Restore into an empty database:

```bash
fsd exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < finsmartdoc-YYYY-MM-DD.dump
```

Files (briefly stops the storage service for a consistent copy):

```bash
fsd stop s3 && docker run --rm -v finsmartdoc-prod_s3-data:/data -v "$PWD":/backup alpine tar czf /backup/s3-$(date +%F).tgz -C /data . && fsd start s3
```

Also keep a copy of `.env.production`, especially `AUTH_ENCRYPTION_KEY`: without it,
enrolled 2FA authenticators and recovery codes stop working.

## 6. Operations

| Task | Command |
|---|---|
| Follow logs | `fsd logs -f api worker` |
| Health | `fsd exec api node -e "fetch('http://127.0.0.1:4000/health').then(r=>r.text()).then(console.log)"` |
| Restart one service | `fsd restart worker` |
| Database shell | `fsd exec postgres sh -c 'psql -U "$POSTGRES_USER" "$POSTGRES_DB"'` |
| Stop everything | `fsd down` (volumes are kept; `down -v` would delete all data) |

Logs are JSON (pino and Caddy) on stdout. Docker keeps them per container; for long-term
storage, point Docker's logging driver at your log service. The API never logs document
contents, prompts or secrets at `info`.

Things worth watching:
- The `query_logs` and `usage_events` tables show the questions asked and the cloud
  tokens used per day.
- The global caps `CLOUD_GLOBAL_PER_DAY` and `CLOUD_GLOBAL_TOKENS_PER_DAY` stop cloud
  answers for the rest of the UTC day once they are reached.
- Disk usage of the two volumes.

## 7. Variations

**Managed storage (AWS S3, Cloudflare R2, Backblaze B2):**
1. Create the bucket and an access key limited to it.
2. In `.env.production`, set `S3_ENDPOINT` (omit it for AWS), `S3_REGION`, `S3_BUCKET`,
   `S3_ACCESS_KEY` and `S3_SECRET_KEY`. For AWS, also set `S3_FORCE_PATH_STYLE=false`.
3. In `compose.prod.yaml`, delete the `s3` and `s3-init` services and the
   `s3-init` entries under `depends_on`.

**Managed Postgres (Neon, Supabase, RDS, Crunchy):**
1. Use a provider that offers the `vector` extension (pgvector 0.8 or newer).
2. Replace the `DATABASE_URL` lines in `compose.prod.yaml` with the provider's
   connection string (with `?sslmode=require`).
3. Remove the `postgres` service.

**Platforms without Docker Compose (Fly.io, Render, Railway, Kubernetes):** build the two
images from the `Dockerfile`:
- **web:** pass the build argument `API_INTERNAL_URL=<the API's private URL>`. Next
  bakes it into the build, so the API's address must be known when the image is built.
- **server:** run it three ways: the API (the default command), the worker
  (`working_dir /app/apps/worker`, same command), and the migrations as a release
  step (`node --import tsx src/cli/migrate.ts`).
- **Environment:** set the variables from the `x-app-env` block and the `api` service
  in `compose.prod.yaml`. Set `TRUST_PROXY` to match the platform's proxy so rate
  limits see real client IPs.
- **Exposure:** only expose the web service publicly.

**Closed deployment:** `AUTH_SIGNUP_ENABLED=false` and `GUEST_ENABLED=false` stop new
accounts and demo guests.

## 8. Local models in production

Local models run on each visitor's own computer and are called from their browser
(ADR 0010), so the server needs nothing for them. Visitors must allow your site's
origin in their model server:
- **LM Studio:** turn on "Enable CORS".
- **Ollama:** set `OLLAMA_ORIGINS=https://<your domain>`.

Some browsers ask the visitor's permission before a public site may reach `localhost`.

## 9. Before going live

- [ ] DNS points at the server; `https://<domain>` loads with a valid certificate
- [ ] `.env.production` filled in, `chmod 600`, and a copy stored safely
- [ ] Anthropic spend limit set (if the cloud model is enabled)
- [ ] Firewall: only 22 (restricted), 80 and 443 open
- [ ] Backups scheduled (for example a nightly cron with the commands above) and one
      restore tested
- [ ] Sign up, upload a document, ask a question, open a citation
- [ ] Optional: turn on 2FA for your own account
