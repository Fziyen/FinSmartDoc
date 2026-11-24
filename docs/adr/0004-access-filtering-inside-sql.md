# 0004: Access filtering inside the retrieval SQL

**Status:** Accepted (phase 1; auth itself arrives in phase 4)

## Context
Employees may only see documents they are allowed to read. Filtering after retrieval
(take the top 8, then drop forbidden ones) leaks information through ranking and
timing, and can return fewer results than requested.

## Decision
- `documents` has `owner_id` and `acl_principals text[]` (GIN-indexed) from day one.
- One function, `canReadDocument(user)`, builds the condition
  `owner_id = user OR acl_principals && user.principals`. Every query that reads
  documents or chunks uses it inside SQL: retrieval, document list and detail, and the
  citation source endpoint.
- Until phase 4, `resolveUserContext()` read an `x-user-id` header (falling back to
  `DEV_USER_ID`). Phase 4 replaced it with `requireUser()`, which takes the user from
  the session cookie (ADR 0008); nothing downstream changed.

## Consequences
- Forbidden documents never become candidates, so top-k is always computed over
  readable chunks only. Tests cover owners, ACL sharing, group principals, and
  documents that are not yet ready.
- Group principals (e.g. `group:finance`) already work at the SQL level.
