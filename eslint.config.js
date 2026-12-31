import fs from 'node:fs';
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import importPlugin from 'eslint-plugin-import';
import prettier from 'eslint-config-prettier';

// ---------------------------------------------------------------------------
// Feature-folder zones (plan Appendix E, E-F.4). src/ is a kernel plus one
// folder per feature under src/features/<url-segment>/. The zones below are
// built from the folders on disk, not a hand-kept list:
//   A. a feature imports only itself and the kernel;
//   B. inside a feature, engine <- state <- screens;
//   C. team/gap and team/roster never import each other;
//   D. the kernel never imports a feature;
//   E. the kernel layering: domain -> lib -> engine -> importers -> derive ->
//      state -> components (engine and derive tests are exempt: the oracle is
//      built on the seed);
//   F. src never imports server, db or app; db imports the kernel only;
//      non-test server and API code may import a feature's engine/ only.
// `except` paths are relative to `from` and must be plain directories.
const FEATURES = fs
  .readdirSync('src/features', { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort();
const has = (rel) => fs.existsSync(`src/features/${rel}`);
const KERNEL = ['domain', 'lib', 'engine', 'importers', 'derive', 'state', 'components'];

function featureZones() {
  const zones = [];
  for (const f of FEATURES) {
    zones.push({
      target: `./src/features/${f}`,
      from: './src/features',
      except: [`./${f}`],
      message: `Cross-feature import. src/features/${f} may import only itself and the kernel (src/ outside features/).`,
    });
    if (has(`${f}/engine`))
      zones.push({
        target: `./src/features/${f}/engine`,
        from: `./src/features/${f}`,
        except: ['./engine'],
        message: 'A feature engine is pure: it must not import the feature state or screens.',
      });
    if (has(`${f}/state`))
      zones.push({
        target: `./src/features/${f}/state`,
        from: `./src/features/${f}`,
        except: has(`${f}/engine`) ? ['./state', './engine'] : ['./state'],
        message: 'Feature state may import the feature engine, never its screens.',
      });
  }
  if (has('team/gap') && has('team/roster'))
    zones.push(
      {
        target: './src/features/team/gap',
        from: './src/features/team/roster',
        message: 'Gap and roster are siblings: share through src/features/team/ or the kernel.',
      },
      {
        target: './src/features/team/roster',
        from: './src/features/team/gap',
        message: 'Gap and roster are siblings: share through src/features/team/ or the kernel.',
      },
    );
  for (const k of [...KERNEL, 'styles', 'test'])
    zones.push({
      target: `./src/${k}`,
      from: './src/features',
      message: 'The kernel never imports a feature.',
    });
  KERNEL.forEach((k, i) => {
    const above = KERNEL.slice(i + 1).map((u) => `./src/${u}`);
    if (!above.length) return;
    const target = k === 'engine' || k === 'derive' ? `./src/${k}/**/!(*.test).ts` : `./src/${k}`;
    zones.push({
      target,
      from: above,
      message: `Kernel layering: src/${k} must not depend on ${KERNEL.slice(i + 1).join(', ')}.`,
    });
  });
  zones.push(
    {
      target: './src',
      from: ['./server', './db', './app'],
      message: 'src/ is the client and shared code: it never imports server, db or app.',
    },
    {
      target: './db',
      from: ['./server', './app', './src/features'],
      message: 'db/ imports the kernel only.',
    },
  );
  const engines = FEATURES.filter((f) => has(`${f}/engine`)).map((f) => `./${f}/engine`);
  for (const target of ['./server/**/!(*.test).ts', './app/api/**/!(*.test).ts'])
    zones.push({
      target,
      from: './src/features',
      except: engines,
      message: "Server and API code may import a feature's engine/ only.",
    });
  return zones;
}

export default tseslint.config(
  {
    ignores: [
      'dist',
      '.next-e2e', // the e2e dev server's own build directory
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
      'UF Cockpit Requests', // requesters' files, shared through OneDrive
      // Vendor agent skills, installed by `vercel install neon` and the Auth0
      // integration -- not this repo's code. Their ACUL templates are browser
      // snippets with no eslint env, so they trip `no-undef` on `document`.
      // Gitignored (see .gitignore), which is why CI stays green without this.
      '.agents',
      '.claude/skills',
      // A mirror of `node_modules/next/dist/docs`, written by
      // `npm run docs:mirror`. Somebody else's documentation.
      'vendor-docs',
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

      // Cycles, and the feature-folder layering (README, Architecture). The zones
      // are generated from src/features/ by featureZones() above, so a new
      // feature folder is sealed the day it appears.
      'import/no-cycle': ['error', { maxDepth: 6 }],
      'import/no-restricted-paths': ['error', { zones: featureZones() }],
    },
  },
  // R6: Node built-ins in src/ only in files named *.node.ts / *.node.test.ts,
  // which tsconfig.node.json checks and tsconfig.browser.json leaves out.
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/**/*.node.ts', 'src/**/*.node.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '^(node:.*|fs|fs/.*|path|path/.*|url|os|child_process|crypto)$',
              message: 'Node built-in in src/: name the file *.node.ts (or *.node.test.ts).',
            },
          ],
        },
      ],
    },
  },
  // The modules plain `node` loads (db/ imports them with no bundler): no `@/`
  // alias at runtime. Type-only imports are erased, so they may use it.
  {
    files: [
      'src/domain/{generated,monitor,pages,personEmail,sowFields,timelines,timelinesLinks,timelinesLinks.cases,projectNames}.ts',
      'src/importers/privacy.ts',
      'src/state/pageOwnership.ts',
      'src/state/slices/shared.ts',
      'src/features/scenarios/engine/plan.ts',
    ],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/*'],
              allowTypeImports: true,
              message: 'Loaded by bare node: import relatively, with the .ts extension.',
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
  // design/*.mjs and docs/access-guide/*.mjs are Playwright harnesses: Node scripts that CARRY browser
  // code. contrast.mjs's probe, measure.mjs's geometry pass and shoot*.mjs's
  // fixups are serialised into the page by `page.evaluate`, so `document` and
  // `window` are legitimately in scope there even though the file runs under
  // Node. Linting them as Node-only reported 13 `no-undef` errors per file for
  // code that is correct, which is how `npm run lint` came to be red on a tree
  // where every app file was clean.
  {
    files: ['design/**/*.mjs', 'docs/access-guide/**/*.mjs'],
    languageOptions: {
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser },
    },
  },
  // infra/ is source that runs somewhere ELSE. `auth0/post-login-action.js` is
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
  // The access guide's build script is CommonJS: it is run with plain `node` and
  // the repo is "type": "module", so the extension carries the module system.
  // (Its .mjs capture scripts lint under the **/*.mjs block above.)
  {
    files: ['docs/access-guide/**/*.cjs'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  // Formatting is Prettier's job; keep ESLint out of it. MUST stay last.
  prettier,
);
