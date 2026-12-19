import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import importPlugin from 'eslint-plugin-import';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: [
      'dist',
      '.next', // Next's build output, including the route types it generates
      'next-env.d.ts',
      'coverage',
      'node_modules',
      '**/*.generated.ts',
      'src/state/seed.generated.json',
      // Second checkouts of this repo, living inside it. ESLint does not read
      // .gitignore, so without this `npm run lint` walks every agent worktree
      // and reports the same file once per branch -- tens of thousands of
      // errors about code you are not editing. `.prettierignore` carries the
      // same entry for the same reason; CI never hits it because a fresh
      // checkout has no worktrees.
      '.claude/worktrees',
      // Vendor agent skills, installed by `vercel install neon` and the Auth0
      // integration -- not this repo's code. Their ACUL templates are browser
      // snippets with no eslint env, so they trip `no-undef` on `document`.
      // Gitignored (see .gitignore), which is why CI stays green without this.
      '.agents',
      '.claude/skills',
      // A mirror of `node_modules/next/dist/docs`, written by
      // `npm run docs:mirror`. Somebody else's documentation.
      'vendor-docs',
      // A built @carbon/charts bundle, vendored so the mockups can render real
      // charts without a network fetch. Somebody else's minified code, and on
      // its own the large majority of the errors `npm run lint` was reporting.
      'design/mockups/vendor',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
      'jsx-a11y': jsxA11y,
      import: importPlugin,
    },
    settings: {
      'import/resolver': {
        typescript: { project: './tsconfig.json' },
        node: { extensions: ['.js', '.ts', '.tsx'] },
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],

      // A stale dependency here does not crash — it serves the WRONG euro, which
      // is why this matters in a costing app. 129 hook sites went unchecked.
      ...reactHooks.configs.recommended.rules,
      // exhaustive-deps is an ERROR here, not the default warning: a stale
      // dependency does not crash, it serves the WRONG euro.
      'react-hooks/exhaustive-deps': 'error',

      // Was WARN while finding C14 was outstanding — ~13 components mirrored a
      // prop into state and re-synced it in an effect. They are all converted
      // now (render-time adjustment, mount-on-open dialogs, or a derived value),
      // so this is back to an error and stays that way.

      // Fast Refresh only works when a module's exports are all components.
      'react-refresh/only-export-components': ['error', { allowConstantExport: true }],

      // Visible a11y effort across the views, previously unenforced.
      ...jsxA11y.flatConfigs.recommended.rules,

      // Cycles, and the layering rule slice 3 established: a view may not reach
      // into another view. Shared derivations live in src/derive/.
      'import/no-cycle': ['error', { maxDepth: 6 }],
      'import/no-restricted-paths': [
        'error',
        {
          zones: [
            {
              target: './src/views/Cockpit',
              from: [
                './src/views/Capacity',
                './src/views/Contract',
                './src/views/Data',
                './src/views/Demand',
                './src/views/Roadmap',
                './src/views/Plans',
                './src/views/Timelines',
              ],
              message: 'Cross-view import. Put the shared piece in src/derive/ or src/components/.',
            },
            {
              target: './src/views/Capacity',
              from: [
                './src/views/Cockpit',
                './src/views/Contract',
                './src/views/Data',
                './src/views/Demand',
                './src/views/Roadmap',
                './src/views/Plans',
                './src/views/Timelines',
              ],
              message: 'Cross-view import. Put the shared piece in src/derive/ or src/components/.',
            },
            {
              target: './src/views/Contract',
              from: [
                './src/views/Capacity',
                './src/views/Cockpit',
                './src/views/Data',
                './src/views/Demand',
                './src/views/Roadmap',
                './src/views/Plans',
                './src/views/Timelines',
              ],
              message: 'Cross-view import. Put the shared piece in src/derive/ or src/components/.',
            },
            {
              target: './src/views/Demand',
              from: [
                './src/views/Capacity',
                './src/views/Cockpit',
                './src/views/Contract',
                './src/views/Data',
                './src/views/Roadmap',
                './src/views/Plans',
                './src/views/Timelines',
              ],
              message: 'Cross-view import. Put the shared piece in src/derive/ or src/components/.',
            },
            {
              target: './src/views/Roadmap',
              from: [
                './src/views/Capacity',
                './src/views/Cockpit',
                './src/views/Contract',
                './src/views/Data',
                './src/views/Demand',
                './src/views/Plans',
                './src/views/Timelines',
              ],
              message: 'Cross-view import. Put the shared piece in src/derive/ or src/components/.',
            },
            {
              // Delivery plans shares its search with Demand through
              // src/derive/projectSearch.ts, not by reaching into Demand.
              target: './src/views/Plans',
              from: [
                './src/views/Capacity',
                './src/views/Cockpit',
                './src/views/Contract',
                './src/views/Data',
                './src/views/Demand',
                './src/views/Roadmap',
                './src/views/Team',
                './src/views/Timelines',
              ],
              message: 'Cross-view import. Put the shared piece in src/derive/ or src/components/.',
            },
            {
              // Timelines copies what it needs from Plans (axis maths, status
              // shapes, the burn-up encoding) rather than importing it.
              target: './src/views/Timelines',
              from: [
                './src/views/Capacity',
                './src/views/Cockpit',
                './src/views/Contract',
                './src/views/Data',
                './src/views/Demand',
                './src/views/Plans',
                './src/views/Roadmap',
                './src/views/Team',
              ],
              message: 'Cross-view import. Put the shared piece in src/derive/ or src/components/.',
            },
            {
              // The Timelines engine is as pure as the rest of src/engine.
              target: './src/engine/timelines',
              from: ['./src/views', './src/components', './src/state'],
              message: 'The engine is pure and must not depend on React or the views.',
            },
            {
              // The engine and the domain are the floor: they must not depend up.
              // Tests are exempt — the oracle is BUILT on the seed by design.
              target: './src/engine/!(*.test).ts',
              from: ['./src/views', './src/components', './src/state'],
              message: 'The engine is pure and must not depend on React or the views.',
            },
            {
              target: './src/domain',
              from: ['./src/views', './src/components', './src/state', './src/engine'],
              message: 'domain/ is the floor of the dependency graph.',
            },
          ],
        },
      ],
    },
  },
  // app/ — the App Router's file conventions. A layout or page module exports
  // `metadata`, `viewport` and route-segment config ALONGSIDE its component,
  // because that is the framework's interface, so only-export-components has to
  // know the list rather than be switched off. Everything else about the rule
  // still applies: a helper exported from a page is still a Fast Refresh bug.
  {
    files: ['app/**/*.tsx', 'app/**/*.ts'],
    rules: {
      'react-refresh/only-export-components': [
        'error',
        {
          allowConstantExport: true,
          allowExportNames: [
            'dynamic',
            'dynamicParams',
            'revalidate',
            'fetchCache',
            'runtime',
            'preferredRegion',
            'maxDuration',
            'metadata',
            'generateMetadata',
            'viewport',
            'generateViewport',
            'generateStaticParams',
          ],
        },
      ],
    },
  },
  // Local tooling scripts (scripts/*.mjs) — plain ESM running under Node only.
  {
    files: ['**/*.mjs'],
    languageOptions: {
      sourceType: 'module',
      globals: { ...globals.node },
    },
  },
  // design/*.mjs are Playwright harnesses: Node scripts that CARRY browser
  // code. contrast.mjs's probe, measure.mjs's geometry pass and shoot*.mjs's
  // fixups are serialised into the page by `page.evaluate`, so `document` and
  // `window` are legitimately in scope there even though the file runs under
  // Node. Linting them as Node-only reported 13 `no-undef` errors per file for
  // code that is correct, which is how `npm run lint` came to be red on a tree
  // where every app file was clean.
  {
    files: ['design/**/*.mjs'],
    languageOptions: {
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser },
    },
  },
  // infra/ is source that runs somewhere ELSE. `auth0-post-login-action.js` is
  // pasted into an Auth0 Action, whose sandbox is CommonJS and supplies its own
  // `exports` -- so it is linted as CommonJS-under-Node rather than as part of
  // this app's ESM. It is committed so the code running in the tenant is
  // reviewable and diffable; nothing here imports it.
  {
    files: ['infra/**/*.js'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
  },
  // Formatting is Prettier's job; keep ESLint out of it. MUST stay last.
  prettier,
);
