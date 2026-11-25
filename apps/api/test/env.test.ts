import { describe, expect, it } from 'vitest';
import { loadEnv, productionProblems } from '../src/env.js';

const SAFE = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://app:s3cret-long-password@db:5432/app',
  APP_ORIGINS: 'https://docs.example.com',
  AUTH_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
  S3_BUCKET: 'documents',
  S3_ACCESS_KEY: 'app',
  S3_SECRET_KEY: 'another-long-secret',
  VOYAGE_API_KEY: 'pa-test',
};

describe('productionProblems', () => {
  it('accepts a complete production configuration', () => {
    expect(productionProblems(loadEnv(SAFE))).toEqual([]);
  });

  it('flags every development shortcut', () => {
    const problems = productionProblems(
      loadEnv({
        ...SAFE,
        DATABASE_URL: 'postgres://finsmartdoc:finsmartdoc@localhost:5432/finsmartdoc',
        APP_ORIGINS: 'http://localhost:3000,https://docs.example.com',
        AUTH_ENCRYPTION_KEY: '',
        AUTH_COOKIE_SECURE: 'false',
        S3_SECRET_KEY: 'finsmartdoc-dev-secret',
        EMBEDDING_PROVIDER: 'fake',
        LLM_PROVIDER: 'fake',
      }),
    );
    expect(problems).toHaveLength(7);
    expect(problems.join('\n')).toMatch(/AUTH_ENCRYPTION_KEY/);
    expect(problems.join('\n')).toMatch(/http:\/\/localhost:3000 is not HTTPS/);
    expect(problems.join('\n')).toMatch(/development password/);
  });
});
