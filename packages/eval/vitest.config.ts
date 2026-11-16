import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: '@finsmartdoc/eval',
    testTimeout: 60_000,
  },
});
