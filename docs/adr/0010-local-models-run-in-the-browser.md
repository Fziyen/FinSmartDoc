# 0010: Local models run on the user's computer, called from the browser

**Status:** Accepted. Supersedes the server-side Ollama tier from ADR 0009.

## Context
"Local AI" should mean a model on the *visitor's* machine, chosen by them: LM Studio
(the default), Ollama, or any other OpenAI-compatible server (llama.cpp, vLLM, LocalAI,
Jan…), with any model they have. A hosted server cannot reach a visitor's `localhost`,
and letting the server call user-supplied URLs would be a server-side request forgery
hole. The design rules still apply: retrieval and access filtering stay on the server,
and every citation is validated server-side against what was retrieved (rule 5), and
every query is logged (rule 6). This mirrors the provider layer of the EasyJSON project.

## Decision
A local answer takes three steps:

1. `POST /query/local/prepare` `{ question, documentIds?, provider, model }`: hybrid
   retrieval with the SQL access filter, logged in `query_logs` as pending
   (`llm_tier = 'local'`, `completed_at` null). Returns the chat messages and the
   answer's JSON Schema, or the abstention directly when nothing was retrieved.
2. The browser sends the messages to the user's server through `@finsmartdoc/local-ai`
   (no dependencies, no Node APIs): OpenAI-style `/chat/completions` with a
   `json_schema` response format (retried without it for servers that reject it), or
   Ollama's `/api/chat` with `format` set to the schema. Output streams, so the UI shows
   progress and can stop a run.
3. `POST /query/local/:id/complete` `{ output, model, generateMs, usage }`: the server
   reloads the pending query (same user, under 10 minutes old, not yet completed),
   re-reads the retrieved chunks through the access rule, parses the raw output
   tolerantly (reasoning tags, code fences, chatter around the JSON), resolves citations
   against exactly those chunks, and completes the log row. Malformed output is 422 and
   logged; `POST /query/local/:id/fail` records errors the browser hit.

Safety and privacy:
- The client only talks to loopback hosts, and the page CSP's `connect-src` allows
  `localhost` and `127.0.0.1` on any port, so excerpts never go to a third party from
  this path. (CSP host sources cannot express IPv6 literals, so `[::1]` URLs are blocked
  by the browser; use `localhost`.) The server never learns or calls the user's model URL.
- The browser can lie about what the model said, but only about its own answer: it
  cannot read documents outside its access, citations to chunks that were not
  retrieved are dropped, and quotes are verified against the stored text.
- `upgrade-insecure-requests` was removed from the CSP, because it would rewrite
  `http://localhost` model calls to https; HSTS keeps the site on HTTPS.

Settings (provider, URL and model per provider) live in the browser's localStorage, with
LM Studio selected by default. Model lists come from each server (`/v1/models`,
`/api/tags`), with embedding models filtered out.

## Consequences
- The local tier costs the host nothing, so it has no daily quota. The cloud tier
  keeps its metering (ADR 0009). The server no longer calls Ollama itself; `OLLAMA_*`
  settings remain for the eval harness.
- Visitors must allow this site in their server: "Enable CORS" in LM Studio, or
  `OLLAMA_ORIGINS` for Ollama. Browsers may also ask for permission to reach local
  network services from a public site.
- Quality depends on the visitor's model. In testing, Ollama `qwen3.5:4b` answered with
  verified citations. LM Studio `qwen/qwen3.5-9b` answered correctly, but returned its
  JSON in `reasoning_content` (handled by the adapter) and omitted citations, which the
  server reports honestly as an uncited answer.
- `pnpm smoke` uses the same three steps from Node (`SMOKE_LOCAL_PROVIDER`,
  `SMOKE_LOCAL_URL`, `SMOKE_LOCAL_MODEL`; LM Studio by default).
