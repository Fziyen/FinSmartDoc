# 0007: RustFS instead of MinIO for local S3

**Status:** Accepted (phase 1)

## Context
The original plan named MinIO for local S3. The MinIO Community Edition repository was
archived in April 2026 and its official image can no longer be pulled.

## Decision
Run **RustFS** (`rustfs/rustfs:1.0.6`, Apache-2.0) in docker-compose, with a one-shot
`aws-cli` container that creates the bucket. Application code uses only the plain S3 API
through `@aws-sdk/client-s3` (`forcePathStyle` for local servers).

## Consequences
- Switching to AWS S3, Cloudflare R2, a MinIO fork or Garage is a configuration change.
- Integration tests run against the same RustFS image as docker-compose.
