// Dev/preview-server persistence: mounts the /api/state middleware backed by a
// Postgres store.
//
// The database IS the source of truth. Every browser on the dev server reads and
// writes the same store, and it survives browser-storage clears. See
// data/README.md for the whole chain.
//
// WHICH DATABASE, in one rule: `DATABASE_URL` if it is set, otherwise an
// embedded PGlite database.
//
//   * DATABASE_URL set -- a Neon branch (or any Postgres). This is the deployed
//     configuration, reachable locally by exporting one variable, which is the
//     whole reason the storage port shipped separately from the framework one.
//   * unset -- PGlite, Postgres compiled to WASM inside this process. Identical
//     SQL, no service, no account, no network. `COCKPIT_PGDATA` gives it a
//     directory so the data survives a restart; without one it is in memory and
//     every `npm run dev` starts from db/seed.sql.
//
// The e2e suite (playwright.config.ts) BLANKS both variables, so its dev server
// gets an in-memory database that lives and dies with the run. The browser tests
// therefore run against db/seed.sql -- committed, deterministic, no client names
// in a screenshot or a CI log -- and CI, which has no data/ directory at all,
// needs nothing to open.
//
// This whole plugin is Phase 2's to delete: Vercel runs neither `configureServer`
// nor `configurePreviewServer`, which is why /api/state does not exist in a
// production build today. db/api.ts holds the logic precisely so that moving it
// to a route handler is a re-mount and not a rewrite.

import type { Plugin, ViteDevServer, PreviewServer } from 'vite';
import path from 'node:path';
import type { StateStore } from './db/store.ts';

export interface StatePersistenceOptions {
  /** Postgres connection string. Defaults to `DATABASE_URL`. */
  databaseUrl?: string;
  /**
   * PGlite storage directory, relative to the Vite root or absolute. Defaults to
   * `COCKPIT_PGDATA`; unset means in-memory.
   */
  dataDirName?: string;
}

/** Vite plugin: serves the AppState API on both the dev and preview servers. */
export function statePersistence(options: StatePersistenceOptions = {}): Plugin {
  // `||`, not `??`: an EMPTY variable means "not set". playwright.config.ts
  // blanks both rather than deleting them (Playwright merges its env over the
  // parent's, so an absent key inherits), and `path.resolve(root, '')` would
  // otherwise hand PGlite the repo root as its data directory.
  const databaseUrl = options.databaseUrl || process.env.DATABASE_URL || undefined;
  const dataDirName = options.dataDirName || process.env.COCKPIT_PGDATA || undefined;

  // One store per Vite process. Both the store and the database driver are
  // imported only when a server actually starts, so `vite build`, `vitest` and
  // any other config load never open a database.
  let store: StateStore | null = null;

  const mount = async (server: ViteDevServer | PreviewServer): Promise<void> => {
    const [{ createStateMiddleware }, { StateStore }] = await Promise.all([
      import('./db/api.ts'),
      import('./db/store.ts'),
    ]);
    // path.resolve leaves an absolute COCKPIT_PGDATA alone, so the override takes
    // either a path relative to the Vite root or an absolute one (a temp dir).
    const dataDir =
      dataDirName === undefined ? undefined : path.resolve(server.config.root, dataDirName);
    store ??= await StateStore.open({ databaseUrl, dataDir });
    server.middlewares.use(createStateMiddleware(store));
    server.httpServer?.on('close', () => {
      void store?.close();
      store = null;
    });
  };

  return {
    name: 'ufrm-state-persistence',
    configureServer: mount,
    configurePreviewServer: mount,
  };
}
