import { defineProject } from 'vitest/config';

export default defineProject({
  test: {
    name: '@finsmartdoc/web',
    include: ['test/**/*.test.ts'],
  },
});
