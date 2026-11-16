# 0005: LLM and embedding providers behind interfaces

**Status:** Accepted (phase 1, local LLM added in milestone 6)

## Context
Models change quickly, and the phase 2 evaluation harness should compare them. Tests
must not call paid APIs. Demos should be possible without keys.

## Decision
`packages/core` defines `EmbeddingProvider` and `LlmProvider`. Implementations are
picked from env vars by factory functions; model names are env vars too.

| Role | Default | Alternatives |
|---|---|---|
| LLM | Anthropic **Claude Haiku 5.5** (`claude-haiku-5-5`), effort `low` | `ollama` (free local model, default `qwen3:4b`), `fake` (extractive, offline) |
| Embeddings | **Voyage `voyage-4`**, 1024 dims, `input_type` document/query | `fake` (deterministic hashed bag of words) |

Why these defaults: Haiku 5.5 costs $0.10 / $0.50 per million tokens, about $0.0005 per
question, and follows the citation rules well. Voyage 4 is multilingual, has separate
query/document modes, and supports a 1024-dimension output.

## Consequences
- Embeddings live in `chunk_embeddings(chunk_id, model)`, so several models can be
  stored side by side and compared without re-ingesting.
- Changing the embedding model requires re-ingesting (retrieval only uses vectors from
  the current model).
- Providers classify errors as retryable or permanent; the worker retries only the
  former, and the API maps them to 503 vs 502.
- Small local models follow the citation rules less reliably; server-side citation
  validation ([0006](0006-server-side-citation-validation.md)) absorbs that.
