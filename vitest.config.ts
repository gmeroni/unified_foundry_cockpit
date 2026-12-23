import { fileURLToPath } from 'node:url';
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
// PLUS ONE ALIAS THAT IS NOT IN alias.config.mjs, and it stays out of it on
// purpose. `next/font/local` is a build-time macro, not a library: outside the
// Next compiler the published module's default export is not callable, so
// app/fonts.ts throws at import and app/boundaries.test.tsx -- which renders
// app/global-error.tsx -- fails as a whole SUITE rather than as an assertion.
// src/test/nextFontLocal.ts stands in. It belongs here rather than in the
// shared alias file because the other two consumers of that file
// (scripts/oracle-live.mjs, scripts/gen-seed.mjs) load engine modules that have
// never heard of `next/font`, and a stub in their resolver would be a lie about
// what they need.
const resolve = {
  alias: {
    ...resolveAlias.alias,
    'next/font/local': fileURLToPath(new URL('./src/test/nextFontLocal.ts', import.meta.url)),
  },
};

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
  // src/features/**/*.test.tsx; the jsdom project catches those. Node 24 is pinned.
  test: {
    // `coverage` is the ONLY option that belongs here: it is root-only and reads
    // the whole run.
    //
    // TWO THINGS HAVE BEEN DELETED FROM THIS BLOCK, both for the same reason, and
    // the reason is worth stating once so nothing drifts back in: a root `test`
    // option does NOT reach a `projects` entry. Every run goes through the
    // projects below -- `vitest --config` one-offs and the IDE integrations
    // included -- so anything here that is not root-only silently does nothing.
    //
    //   * `setupFiles`, which was the third bug the first component test found.
    //     `vitest.setup.ts` registers the jest-dom matchers and had never run in
    //     this repo's whole life. Nothing noticed, because until then no test used
    //     a jest-dom matcher. It sits on the jsdom project now.
    //   * `globals: true`, which the comment here used to claim belonged at the
    //     root. It did not; it was inert, and documenting an inert line is weaker
    //     than removing it. The jsdom project sets it, which is the only place it
    //     takes effect. The node project deliberately does not: every test under
    //     it imports `describe`/`expect`/`it` explicitly, which is why nothing
    //     ever noticed this either.
    coverage: {
      provider: 'v8',
      include: [
        'src/engine/**',
        'src/state/**',
        'src/lib/**',
        'src/domain/**',
        'src/features/*/engine/**',
        'src/features/*/state/**',
        'src/features/**/*.ts', // Client-facing money math logic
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
          // server/ was declared here with nothing to match, on purpose, against
          // the day something needed it. `server/state.test.ts` is that day: it
          // holds the redaction decision and the seed re-check, and a file about
          // redaction that silently never ran would be the worst possible
          // outcome. Count the `node` project's files if this is ever in doubt.
          //
          // `app/**/*.test.ts` WAS ADDED FOR A HOLE, AND THEN A FILE ARRIVED.
          // Before it, this project stopped at `server/` and the jsdom project
          // below took `app/**/*.test.tsx` -- every test under app/ having been
          // a component. A ROUTE HANDLER test is not: it is plain `.ts`, and it
          // would have matched NOTHING. Collected by no runner, reported by
          // none, and indistinguishable in the tree from a passing test file.
          // This repository has already lost a whole file that way once.
          //
          // `app/api/admin/users/route.test.ts` is that file now -- 26 cases
          // over the admin route's guard, collected by exactly this glob, and
          // `npx vitest run app/api` exits 1 with "No test files found" if the
          // glob is ever narrowed again.
          include: [
            'src/**/*.test.ts',
            'db/**/*.test.ts',
            'server/**/*.test.ts',
            'app/**/*.test.ts',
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
          // `app/` IS IN HERE, and it was added because leaving it out made a
          // whole test file inert. app/route-error.test.tsx sits beside the
          // component it tests, under app/ rather than src/, because the App
          // Router's error.tsx convention puts that component there. With
          // `src/**` alone, `vitest run app/` matched nothing and exited 1 --
          // "No test files found" -- so 96 lines about never rendering a
          // redacted error message had never executed once. Same class of
          // failure as the deleted root `setupFiles` in the note above: config
          // that silently does nothing.
          include: ['src/**/*.test.tsx', 'app/**/*.test.tsx'],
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
