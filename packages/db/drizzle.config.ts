import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema.ts',
  out: './drizzle',
  dbCredentials: {
    url:
      process.env.DATABASE_URL ?? 'postgres://finsmartdoc:finsmartdoc@localhost:5432/finsmartdoc',
  },
  strict: true,
  verbose: true,
});
