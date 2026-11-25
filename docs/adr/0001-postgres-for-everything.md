# 0001: PostgreSQL for data, vectors, full-text search and the job queue

**Status:** Accepted (phase 1)

## Context
The system needs relational data (documents, chunks, logs), vector similarity search,
full-text search in Finnish, English and Swedish, and a background job queue. The usual stack
would be Postgres + a vector database + Redis. For a project of this size, every extra
service adds operations work, failure modes and data that has to be kept in sync.

## Decision
Use one PostgreSQL 18 instance for all of it:
- **pgvector 0.8** for embeddings (`vector(1024)`, HNSW cosine index, iterative scans
  for filtered queries),
- **built-in full-text search** with the `finnish`, `english`, `swedish` and `simple` configs
  (`swedish` added in migration 0006),
- **pg-boss** for the ingest queue (retries with backoff, singleton keys).

## Consequences
- One backup and one connection string. Transactions span chunks, embeddings and
  status updates, so a retried ingest job never leaves half-written data.
- Access filtering, vector search and keyword search happen in one SQL statement
  ([0003](0003-hybrid-retrieval-with-rrf.md), [0004](0004-access-filtering-inside-sql.md)).
- Vector search scales less far than a dedicated engine. That is acceptable here; HNSW
  in pgvector handles millions of rows, and retrieval is behind a function interface if
  this ever needs to change.
- The vector column has a fixed size (1024), so every embedding model we benchmark
  must output 1024 dimensions. All current candidates can.
