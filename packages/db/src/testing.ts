/**
 * Test helper: starts a throwaway pgvector Postgres in Docker (Testcontainers)
 * and applies all migrations. Import from `@finsmartdoc/db/testing` in tests only.
 */
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { createDb, runMigrations, type DbHandle } from './client.js';

/** Same image as docker-compose.yml, so tests run against what dev runs. */
export const POSTGRES_TEST_IMAGE = 'pgvector/pgvector:0.8.7-pg18-trixie';

export interface TestDatabase extends DbHandle {
  connectionString: string;
  container: StartedPostgreSqlContainer;
  /** Deletes all rows from the application tables (keeps schema). */
  truncate(): Promise<void>;
  stop(): Promise<void>;
}

export async function startTestDatabase(): Promise<TestDatabase> {
  const container = await new PostgreSqlContainer(POSTGRES_TEST_IMAGE)
    .withDatabase('finsmartdoc_test')
    .start();
  const connectionString = container.getConnectionUri();
  const handle = createDb({ connectionString, max: 5 });
  await runMigrations(handle.db);

  return {
    ...handle,
    connectionString,
    container,
    truncate: async () => {
      await handle.pool.query(
        'TRUNCATE documents, document_units, chunks, chunk_embeddings, ingestion_runs, query_logs, users, sessions, auth_events, recovery_codes, login_challenges, usage_events CASCADE',
      );
    },
    stop: async () => {
      await handle.close();
      await container.stop();
    },
  };
}
