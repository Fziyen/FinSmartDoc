import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: '@finsmartdoc/core',
    // Pipeline and retrieval tests start a Postgres container (Testcontainers).
    hookTimeout: 120_000,
    testTimeout: 30_000,
  },
});
