# Architecture Decision Records

Short records of decisions that shape the system: the context, the decision, and its
consequences. A new ADR replaces an old one instead of editing it.

| # | Decision | Status |
|---|---|---|
| [0001](0001-postgres-for-everything.md) | PostgreSQL for data, vectors, full-text search and the job queue | Accepted |
| [0002](0002-citable-units-and-exact-offsets.md) | Citable units (pages / sections) with exact character offsets | Accepted |
| [0003](0003-hybrid-retrieval-with-rrf.md) | Hybrid retrieval: pgvector + per-language full-text, fused with RRF | Accepted |
| [0004](0004-access-filtering-inside-sql.md) | Access filtering inside the retrieval SQL | Accepted |
| [0005](0005-providers-behind-interfaces.md) | LLM and embedding providers behind interfaces | Accepted |
| [0006](0006-server-side-citation-validation.md) | Structured answers and server-side citation validation | Accepted |
| [0007](0007-rustfs-for-local-s3.md) | RustFS instead of MinIO for local S3 | Accepted |
| [0008](0008-password-auth-and-server-side-sessions.md) | Password accounts with server-side sessions | Accepted |
| [0009](0009-demo-mode-guests-and-cloud-quotas.md) | Demo mode: guests, sample library and metered cloud answers | Accepted |
| [0010](0010-local-models-run-in-the-browser.md) | Local models run on the user's computer, called from the browser | Accepted |
| [0011](0011-spreadsheets-as-sheet-units.md) | Spreadsheets (XLSX, CSV) as sheet units cited by row range | Accepted |
| [0012](0012-serverless-deployment-on-vercel.md) | Serverless deployment on Vercel, next to the Docker deployment | Accepted |
