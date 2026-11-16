import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: '@finsmartdoc/api',
    hookTimeout: 120_000,
    testTimeout: 30_000,
  },
});
