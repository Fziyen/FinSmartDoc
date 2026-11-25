/**
 * Applies pending database migrations, then exits. Run before starting a new API
 * version (the production compose file does this as a one-shot service).
 */
import { createDb, runMigrations } from '@finsmartdoc/db';
import { z } from 'zod';

const env = z.object({ DATABASE_URL: z.string().min(1) }).parse(process.env);
const handle = createDb({ connectionString: env.DATABASE_URL, max: 1 });
try {
  await runMigrations(handle.db);
  console.log('migrations applied');
} finally {
  await handle.close();
}
