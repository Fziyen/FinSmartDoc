-- pgvector: vector column type + HNSW index for chunk embeddings.
-- gen_random_uuid() and the finnish/english text search configs are built into Postgres 13+.
CREATE EXTENSION IF NOT EXISTS vector;
