# 0008: Password accounts with server-side sessions

**Status:** Accepted (phase 4, milestone A). Optional TOTP (milestone B) and OIDC
sign-in (milestone C) come next, behind the same session layer.

## Context
Until now the API trusted an `x-user-id` header, so anyone could act as anyone. The
app needs sign-in, sign-out and open self sign-up, with no weak link between the
browser, the Next proxy and the API. Two clients exist: the Next web app (same origin
through its `/api/*` rewrite) and scripts (`pnpm smoke`). There is no email service.

## Decision
**Passwords**
- Argon2id through `@node-rs/argon2` with the OWASP minimum (m = 19 MiB, t = 2, p = 1),
  stored as PHC strings. A login transparently re-hashes a password stored with
  weaker parameters.
- Input is NFKC-normalized. Policy follows NIST SP 800-63B: 12 to 128 characters
  (counted in code points), no composition rules, rejected if common, too repetitive
  or built from the email address. Request bodies cap the password at 1 KiB before
  hashing, so hashing cost stays bounded.
- `users.password_hash` is nullable so SSO-only accounts fit later.

**Sessions**
- Opaque 256-bit random token from the OS CSPRNG. Only its SHA-256 is stored
  (`sessions.token_hash`), so a database leak yields no usable tokens. A fast hash is
  enough because the input has 256 bits of entropy.
- Cookie `__Host-fsd_session`: `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, no
  `Domain`. JavaScript never sees it and nothing auth-related is kept in browser
  storage. Browsers accept `Secure` cookies on `http://localhost`.
  `AUTH_COOKIE_SECURE=false` switches to a plain `fsd_session` cookie for plain-HTTP
  hosts other than localhost.
- 12 h sliding idle timeout and a 7-day absolute lifetime, both checked on every
  request. `last_seen_at` is written at most once a minute, and an hourly job prunes
  expired rows.
- Every login issues a new token and deletes the session it replaces (no session
  fixation). Logout deletes the row; "All devices" deletes every session of the user.
- Server-side sessions rather than JWTs, because revocation is immediate and there is
  no signing key to manage. The cost is one indexed lookup per request.

**Request guard (Fastify `onRequest`, runs before the body is read)**
- Routes are protected by default. Only `/health`, `/auth/signup`, `/auth/login` and
  `/auth/logout` opt out (`config: { public: true }`). Unknown routes also answer 401.
- CSRF: every non-GET/HEAD/OPTIONS request must carry an `Origin` in `APP_ORIGINS`,
  login included. Together with `SameSite=Strict`, this is two independent defences.
- Routes get the user from `requireUser(request)`, which feeds the existing
  `canReadDocument()` SQL filter (ADR 0004). The header stub is gone, so there is no
  code path that trusts a client-supplied identity.

**Brute force and enumeration**
- Per-IP rate limits (`@fastify/rate-limit`): 300 requests a minute overall,
  10 login attempts a minute, 10 sign-ups an hour.
- Account lockout: 5 consecutive wrong passwords lock the account for 15 minutes. The
  counter is incremented atomically in SQL, so parallel guesses cannot slip past it.
- Every login failure (unknown email, wrong password, locked account) returns the same
  401 body. Unknown emails are checked against a dummy Argon2 hash, and locked
  accounts still verify, so response times match too.

**Headers and logging**
- API: helmet with `default-src 'none'; frame-ancestors 'self'`, `nosniff`,
  `X-Frame-Options: SAMEORIGIN`, CORP/COOP same-origin, and `Cache-Control: no-store`
  on every response.
- Web: CSP limited to `'self'` (Next still needs inline scripts without nonces),
  `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`,
  a locked-down Permissions-Policy, and HSTS in production. `/api/*` keeps the API's
  headers so the PDF preview can still be framed by the app itself.
- `auth_events` is an append-only audit trail (sign-up, login success, failure and
  lockout, logout, logout everywhere) with IP and user agent. It never holds passwords
  or tokens and survives user deletion (`ON DELETE SET NULL`).
- The web app's `?next=` return path accepts only same-site absolute paths, so it
  cannot be used as an open redirect.

## Threat model (summary)
| Threat | Mitigation |
|---|---|
| Stolen database dump | Argon2id hashes; token hashes only; no secrets in `auth_events` |
| XSS reading the session | `HttpOnly` cookie; strict CSP; React escaping |
| CSRF | `SameSite=Strict` plus the server-side `Origin` allowlist |
| Clickjacking | `frame-ancestors 'none'` / `DENY` on pages |
| Session fixation or replay after logout | New token per login; server-side delete on logout |
| Online password guessing | Per-IP rate limits plus per-account lockout |
| Email enumeration on login | Identical body and timing for every failure |
| Header spoofing of the user id | Removed; identity comes only from the session |
| Cached private responses | `Cache-Control: no-store` on all API responses |
| Open redirect after login | `safeNextPath()` allowlist |

**Accepted risks**
- Sign-up reveals whether an email is registered (409). Without an email channel there
  is no enumeration-proof way to say "already taken". The sign-up rate limit bounds
  probing; email verification can replace it once mail exists.
- Lockout lets someone who knows an email lock that account for 15 minutes at a time.
  Rate limits slow this, and TOTP (milestone B) lowers the value of guessing at all.
- Rate-limit counters live in memory, so they reset on restart and are per instance.
  Moving them to Postgres is a small change if the API ever runs on several instances.
- Documents uploaded before this change belong to the old `dev-user` id, so they are
  not visible to any real account.

## Consequences
- Tests create users and sessions directly and send the real cookie, so every API test
  goes through the production guard. `test/auth.test.ts` covers cookie flags, hashing,
  expiry, lockout, rotation, revocation, CSRF, rate limits, headers and the audit log.
- `pnpm smoke` signs up a throwaway account and checks that the old cookie fails
  after logout.
