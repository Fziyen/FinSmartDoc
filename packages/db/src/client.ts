import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { fileURLToPath } from 'node:url';
import * as schema from './schema.js';

export type Db = NodePgDatabase<typeof schema>;

export interface DbHandle {
  db: Db;
  pool: pg.Pool;
  close(): Promise<void>;
}

export interface CreateDbOptions {
  connectionString: string;
  /** Pool size. Default 10. */
  max?: number;
}

export function createDb({ connectionString, max = 10 }: CreateDbOptions): DbHandle {
  const pool = new pg.Pool({ connectionString, max });
  const db = drizzle({ client: pool, schema });
  return { db, pool, close: () => pool.end() };
}

/** Folder with the generated SQL migrations, resolved relative to this package. */
export const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url));

/** Applies all pending migrations. Safe to run repeatedly. */
export async function runMigrations(db: Db): Promise<void> {
  await migrate(db, { migrationsFolder });
}
