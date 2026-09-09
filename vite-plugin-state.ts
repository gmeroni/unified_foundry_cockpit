// Dev/preview-server persistence: mounts the /api/state middleware backed by a
// SQLite store, `data/cockpit.db` unless COCKPIT_DB says otherwise.
//
// The database IS the source of truth. Every browser on the dev server reads and
// writes the same file, it survives browser-storage clears, and -- unlike the
// JSON file this replaces -- you can open it in any SQLite browser and read the
// projects directly. See data/README.md for the whole chain.
//
// The production static build has no server, so the app falls back to
// localStorage there (see src/state/persistence.ts).
//
// WHICH DATABASE. `COCKPIT_DB` moves the store somewhere else; unset, everything
// behaves exactly as before. The e2e suite (playwright.config.ts) points it at a
// throwaway file so the browser tests run against db/seed.sql -- committed,
// deterministic, no client names in a screenshot or a CI log -- and so CI, which
// has no data/ directory at all, has something to open.
//
// Overriding the database ALSO turns the legacy-JSON import off. That import
// exists to carry a pre-SQLite `data/cockpit-state.json` into a brand-new
// database once (see StateStore.bootstrap); applying it to an overridden path
// would copy the real client dataset into whatever throwaway file the caller
// named -- the precise thing the override is there to avoid. `COCKPIT_LEGACY_JSON`
// opts back in, explicitly.

import type { Plugin, ViteDevServer, PreviewServer } from 'vite';
import path from 'node:path';
import type { StateStore } from './db/store.ts';

/** The store every normal `npm run dev` opens. See data/README.md. */
const DEFAULT_DB_FILE = 'data/cockpit.db';
const DEFAULT_LEGACY_FILE = 'data/cockpit-state.json';

export interface StatePersistenceOptions {
  /** SQLite store, relative to the Vite root. Defaults to `COCKPIT_DB`, then `data/cockpit.db`. */
  dbFileName?: string;
  /** Pre-SQLite JSON store, imported once into a new database. Off unless the store is the default one. */
  legacyFileName?: string;
}

/** Vite plugin: serves the AppState API on both the dev and preview servers. */
export function statePersistence(options: StatePersistenceOptions = {}): Plugin {
  const dbFileName = options.dbFileName ?? process.env.COCKPIT_DB ?? DEFAULT_DB_FILE;
  const explicitLegacy = options.legacyFileName ?? process.env.COCKPIT_LEGACY_JSON;

  // One store per Vite process. Both the store and node:sqlite itself are
  // imported only when a server actually starts, so `vite build`, `vitest` and
  // any other config load never open the database (nor print node:sqlite's
  // experimental warning).
  let store: StateStore | null = null;

  const mount = async (server: ViteDevServer | PreviewServer): Promise<void> => {
    const [{ createStateMiddleware }, { StateStore }] = await Promise.all([
      import('./db/api.ts'),
      import('./db/store.ts'),
    ]);
    // path.resolve leaves an absolute COCKPIT_DB alone, so the override takes
    // either a path relative to the Vite root or an absolute one (a temp dir).
    // Whether the store IS the default one is decided on the resolved paths, not
    // the raw strings: `./data/cockpit.db` and `data\cockpit.db` name the same
    // file and should not disagree about whether the legacy import applies.
    const root = server.config.root;
    const dbFile = path.resolve(root, dbFileName);
    const legacyFile =
      explicitLegacy ??
      (dbFile === path.resolve(root, DEFAULT_DB_FILE) ? DEFAULT_LEGACY_FILE : undefined);
    store ??= new StateStore({
      dbFile,
      legacyJsonFile: legacyFile === undefined ? undefined : path.resolve(root, legacyFile),
    });
    server.middlewares.use(createStateMiddleware(store));
    server.httpServer?.on('close', () => {
      store?.close();
      store = null;
    });
  };

  return {
    name: 'ufrm-state-persistence',
    configureServer: mount,
    configurePreviewServer: mount,
  };
}
