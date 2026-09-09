// Everything under db/ must run under plain `node file.ts`.
//
// Vitest and Vite both compile TypeScript with esbuild, which accepts syntax
// Node's built-in type STRIPPING cannot: parameter properties, enums, namespaces,
// decorators. So a green test suite proves nothing about `node scripts/*.mjs`
// importing these modules -- and that is how the report generator and the seed
// pipeline load them. This spawns a real Node process to close that gap. It
// already caught `constructor(readonly expected: number)` in store.ts.

import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DB_DIR } from './sqlite.ts';

const modules = readdirSync(DB_DIR)
  .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
  .sort();

describe('db/ runs under Node type stripping', () => {
  it('has modules to check', () => {
    expect(modules.length).toBeGreaterThan(0);
  });

  for (const file of modules) {
    it(`imports ${file} in a real node process`, () => {
      const url = pathToFileURL(path.join(DB_DIR, file)).href;
      expect(() =>
        execFileSync(
          process.execPath,
          ['--input-type=module', '-e', `await import(${JSON.stringify(url)})`],
          {
            stdio: 'pipe',
            timeout: 30_000,
          },
        ),
      ).not.toThrow();
    });
  }
});
