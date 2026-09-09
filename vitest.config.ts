import { defineConfig } from 'vitest/config';
import { resolveAlias } from './alias.config.mjs';

// Vitest's own config, split out of vite.config.ts — which no longer exists,
// because the app is a Next.js app now. Vitest still runs on Vite internally, so
// nothing about the test setup had to change; it just needed a home.
//
// The alias lives in alias.config.mjs because the standalone scripts need it too
// (each builds its own `configFile: false` server). tsconfig.base.json's `paths`
// mirrors it for tsc. Vitest `projects` do NOT inherit the root `resolve`, so
// each one repeats it below — without that, aliased imports fail in tests only,
// which is the most expensive place to find out.
const resolve = resolveAlias;

export default defineConfig({
  resolve,
  // The root tsconfig.json says `jsx: preserve` because that is what Next wants;
  // esbuild reads it and would hand Vitest untransformed JSX. Nothing under
  // src/**/*.test.tsx exists yet, so this is the setting that stops the first one
  // failing for a reason that has nothing to do with the test.
  esbuild: { jsx: 'automatic' },
  // Vitest 3 projects: default node environment for pure logic, jsdom only for
  // component tests. A parallel agent may add component tests under
  // src/views/**/*.test.tsx; the jsdom project catches those. Node 22 is the
  // minimum (node:sqlite reads the pre-Postgres store).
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
        'server/**/*.ts', // the store singleton and the boot snapshot read
      ],
    },
    projects: [
      {
        resolve,
        test: {
          name: 'node',
          environment: 'node',
          // scripts/ is in here for one file: the CSS parity harness the Next.js
          // migration trusted. A checker nobody has watched fail is
          // indistinguishable from `exit 0`.
          // server/ is in here with nothing to match yet, on purpose: it holds
          // the globalThis store latch and the rejected-promise retry, and a
          // `server/state.test.ts` that silently never ran would be the worst
          // possible outcome for either.
          include: [
            'src/**/*.test.ts',
            'db/**/*.test.ts',
            'server/**/*.test.ts',
            'scripts/**/*.test.mjs',
          ],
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
