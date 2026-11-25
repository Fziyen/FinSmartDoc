import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Guards for how Vercel builds the API (ADR 0012). Each one broke a real deployment
 * attempt, and none of them shows up in local type checks or tests.
 */
const root = new URL('../../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

describe('Vercel build', () => {
  it('detects src/index.ts as the entry point', () => {
    // Vercel takes the first of app, index, server, src/app, src/index, src/server
    // whose source imports from 'fastify'. src/server.ts does, so src/index.ts must too.
    expect(read('apps/api/src/index.ts')).toMatch(/from\s*'fastify'/);
  });

  it.each(['core', 'db', 'storage'])(
    'gives @finsmartdoc/%s a runtime entry that exists after compilation',
    (name) => {
      // Vercel compiles the .ts files it ships to .js but leaves package.json as it is,
      // so the runtime entry must be a .js file. Types still come from index.ts.
      const pkg = JSON.parse(read(`packages/${name}/package.json`)) as {
        exports: Record<string, unknown>;
      };
      expect(pkg.exports['.']).toEqual({ types: './src/index.ts', default: './src/entry.js' });
      expect(read(`packages/${name}/src/entry.js`)).toMatch(/^export \* from '\.\/index\.js';$/m);
      expect(existsSync(new URL(`packages/${name}/src/index.js`, root))).toBe(false);
    },
  );
});
