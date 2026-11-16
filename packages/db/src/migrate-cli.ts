import { createDb, runMigrations } from './client.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('DATABASE_URL is not set (copy .env.example to .env).');
  process.exit(1);
}

const handle = createDb({ connectionString, max: 1 });
try {
  await runMigrations(handle.db);
  console.log('migrations applied');
} finally {
  await handle.close();
}
