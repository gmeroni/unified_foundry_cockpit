/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { statePersistence } from './vite-plugin-state';
import { resolveAlias } from './alias.config.mjs';
import pkg from './package.json' with { type: 'json' };

// The alias lives in alias.config.mjs because the standalone scripts need it
// too (they build their own `configFile: false` server). tsconfig.json's `paths`
// mirrors it for tsc. Vitest `projects` do NOT inherit the root `resolve`, so
// each one repeats it below — without that, aliased imports fail in tests only.
const resolve = resolveAlias;

// `base` is '/' in dev and for the file:// build; CI sets VITE_BASE to '/<repo>/'
// for the GitHub Pages project site. HashRouter keeps client routing Pages-safe.
export default defineConfig({
  plugins: [react(), statePersistence()],
  base: process.env.VITE_BASE ?? '/',
  resolve,
  // The dev port lives in package.json `config.devPort` — start-cockpit.cmd
  // reads the same field, so the launcher and the server cannot disagree. An
  // explicit PORT (the agent harness sets one) still wins.
  server: {
    port: process.env.PORT ? Number(process.env.PORT) : pkg.config.devPort,
  },
  // Vitest 3 projects: default node environment for pure logic, jsdom only for component tests.
  // A parallel agent may add component tests under src/views/**/*.test.tsx; the jsdom project
  // catches those. Node 22 is the minimum (node:sqlite reads the pre-Postgres store).
  test: {
    globals: true,
    setupFiles: ['./vitest.setup.ts'],
    coverage: {
      provider: 'v8',
      include: [
        'src/engine/**',
        'src/state/**',
        'src/lib/**',
        'src/domain/**',
        'src/views/**/*.ts', // Client-facing money math logic
        'db/**/*.ts',
      ],
    },
    projects: [
      {
        resolve,
        test: {
          name: 'node',
          environment: 'node',
          // scripts/ is in here for one file: the CSS parity harness the Next.js
          // migration will be trusting. A checker nobody has watched fail is
          // indistinguishable from `exit 0`.
          include: ['src/**/*.test.ts', 'db/**/*.test.ts', 'scripts/**/*.test.mjs'],
          // Vitest's 5s default is sized for pure functions, and most of this
          // project is. db/ is not: booting the embedded Postgres these tests run
          // on takes about a second idle and comfortably over five under parallel
          // load, so the default turns a busy CI runner into a red build for a
          // reason that has nothing to do with the code. The files share instances
          // where they can; this is the headroom for the boots that remain.
          testTimeout: 30_000,
          hookTimeout: 30_000,
        },
      },
      {
        resolve,
        test: {
          name: 'jsdom',
          environment: 'jsdom',
          include: ['src/**/*.test.tsx'],
        },
      },
    ],
  },
});
