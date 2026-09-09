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

// `esbuild` DOES NOT INHERIT EITHER, and that was found the hard way: the root
// `esbuild` block below was added so the first `src/**/*.test.tsx` would not fail
// for a reason unrelated to the test, and when that test finally arrived it
// failed with `ReferenceError: React is not defined` anyway. Projects override
// rather than merge, exactly as with `resolve`.
//
// The setting is needed because the root tsconfig.json says `jsx: preserve` —
// which is what Next wants — and esbuild reads it and hands Vitest classic-runtime
// JSX, which needs a `React` in scope that a React 19 component does not import.
// `automatic` is the `react-jsx` transform: the runtime is imported for you.
const jsx = { jsx: 'automatic' } as const;

export default defineConfig({
  resolve,
  // Kept at the root as well as on each project, for anything that reads the
  // config without going through `projects` (`vitest --config` one-offs, and the
  // IDE integrations). It is the projects' copies that actually do the work.
  esbuild: jsx,
  // Vitest 3 projects: default node environment for pure logic, jsdom only for
  // component tests. A parallel agent may add component tests under
  // src/views/**/*.test.tsx; the jsdom project catches those. Node 22 is the
  // minimum (node:sqlite reads the pre-Postgres store).
  test: {
    // `globals` and `coverage` belong here. `setupFiles` USED TO, and that was
    // the third thing the first component test found: a root `test.setupFiles`
    // does not reach a project either, so `vitest.setup.ts` -- which registers
    // the jest-dom matchers -- had never run in this repo's whole life. Nothing
    // noticed, because until now no test used a jest-dom matcher and every test
    // imports `describe`/`expect`/`it` explicitly rather than leaning on
    // `globals`. It now sits on the jsdom project, which is the only one that
    // wants it.
    globals: true,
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
        esbuild: jsx,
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
        esbuild: jsx,
        test: {
          name: 'jsdom',
          environment: 'jsdom',
          include: ['src/**/*.test.tsx'],
          // Here rather than at the root, because a project does not inherit the
          // root's `test` options -- see the note up there. This is what supplies
          // the jest-dom matchers (`toBeInTheDocument`) and the render cleanup
          // between tests; without it the first component test fails with
          // "Invalid Chai property: toBeInTheDocument" and then with "Found
          // multiple elements with the role alert", neither of which is about the
          // component.
          setupFiles: ['./vitest.setup.ts'],
          globals: true,
        },
      },
    ],
  },
});
