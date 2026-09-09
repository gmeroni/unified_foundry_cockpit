// Dev/preview-server persistence: mounts the /api/state middleware backed by
// the SQLite store in data/cockpit.db.
//
// The database IS the source of truth. Every browser on the dev server reads and
// writes the same file, it survives browser-storage clears, and -- unlike the
// JSON file this replaces -- you can open it in any SQLite browser and read the
// projects directly. See data/README.md for the whole chain.
//
// The production static build has no server, so the app falls back to
// localStorage there (see src/state/persistence.ts).

import type { Plugin, ViteDevServer, PreviewServer } from 'vite';
import path from 'node:path';
import type { StateStore } from './db/store.ts';

export interface StatePersistenceOptions {
  /** SQLite store, relative to the Vite root. */
  dbFileName?: string;
  /** Pre-SQLite JSON store, imported once into a new database. */
  legacyFileName?: string;
}

/** Vite plugin: serves the AppState API on both the dev and preview servers. */
export function statePersistence(options: StatePersistenceOptions = {}): Plugin {
  const dbFileName = options.dbFileName ?? 'data/cockpit.db';
  const legacyFileName = options.legacyFileName ?? 'data/cockpit-state.json';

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
    const root = server.config.root;
    store ??= new StateStore({
      dbFile: path.resolve(root, dbFileName),
      legacyJsonFile: path.resolve(root, legacyFileName),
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
