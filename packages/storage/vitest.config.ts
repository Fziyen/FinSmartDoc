import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: '@finsmartdoc/storage',
    // Integration tests start Docker containers (Testcontainers).
    hookTimeout: 120_000,
    testTimeout: 30_000,
  },
});
