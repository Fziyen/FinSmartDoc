# 0009: Demo mode: guests, a shared sample library and metered cloud answers

**Status:** Accepted

## Context
The app is a public portfolio demo. Visitors should be able to try it in one click with
sample documents, add a few of their own, and choose between a free local model and a
paid cloud model (Claude Haiku 5.5). Anyone on the internet can reach it, so the cloud
model must have hard spending limits that do not depend on visitors behaving well.

## Decision
**Guests.** "Try the demo" creates a `kind = 'guest'` account with no credentials
(an unroutable `guest-…@guest.invalid` address) and a session that ends when the
account does (24 h). A 15-minute job deletes expired guests with their documents and
stored files; a guest whose files cannot be deleted is kept and retried. Guests are
rate limited per IP (5 an hour), capped globally (200 alive at once), and cannot use
account settings such as 2FA.

**Sample library.** `pnpm demo:seed` loads 8 invented corpus documents (Finnish and
English, PDF and DOCX) owned by `system:demo` with `acl_principals = {group:demo-samples}`.
Every session gets that principal, so the samples go through the same SQL access rule
as any shared document (ADR 0004). No account owns them, so no one can delete them.
On Vercel the daily cron loads any that are missing (ADR 0012).

**Two model tiers, chosen per question.** `local` runs on the user's own computer
(LM Studio, Ollama or any OpenAI-compatible server, called from their browser; see
ADR 0010), so it costs this server nothing and has no daily quota, only the per-IP
request rate limit that protects retrieval and query embeddings. `cloud` is Anthropic,
available only when `ANTHROPIC_API_KEY` is set.

**Cloud limits, all enforced server-side:**
| Limit | Default | Stops |
|---|---|---|
| Per account per UTC day | guest 5, member 25 | one visitor using everything |
| Per IP per UTC day | 40 | a visitor making many guest accounts |
| Per account per minute | 3 | bursts |
| One answer in flight per account | 1 | parallel requests |
| Whole server per UTC day | 300 answers, 1.5M tokens | everything else: the hard budget |
| Context per answer | 6 chunks; output capped by `LLM_MAX_TOKENS` | expensive single requests |

Every cloud answer is reserved in `usage_events` before the provider is called. The
check and the reservation run under one transaction-scoped advisory lock, so
concurrent requests cannot take the same last slot (tested with parallel requests).
The answer is settled with its token usage. Failed provider calls are marked `failed`
and do not count against the account. Usage rows outlive deleted guests, so the global
budget still counts them.

At $0.10 / $0.50 per million input / output tokens, the global token budget caps
cloud spend at well under $1 a day even in the worst case. As a backstop that does not
depend on this code, set a monthly spend limit on the API key's workspace in the
Claude Console.

**Upload limits** (embedding cost and storage): guests keep at most 3 documents of up
to 5 MB, members 50; uploads per day are capped too (5 / 30), so delete-and-reupload
cannot loop.

## Consequences
- Quota errors are 429 `quota_exceeded`, with `scope` (`user`, `ip`, `global`, `tokens`,
  `burst`, `in_flight`) and `resetsAt`, so the UI can explain what happened and offer
  the local model. `GET /models` returns both tiers and the caller's remaining quota.
- Rate-limit counters are in memory (ADR 0008), but quotas are in Postgres, so
  restarts do not reset spending.
- Accepted risk: an attacker with many IP addresses can create many guests. The global
  daily budget still bounds the cost; it can only make the cloud model unavailable to
  others for the rest of that day.
