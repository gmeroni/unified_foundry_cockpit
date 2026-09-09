// The one StateStore this server process owns, plus the boot snapshot the root
// layout renders with. Server-only: nothing here may be imported from a
// component that ships to the browser.
//
// This is what vite-plugin-state.ts used to be. The plugin held a store per Vite
// process and mounted db/api.ts on `configureServer`; Vercel runs neither, so the
// same two jobs move here -- one process-wide store, and one place that decides
// WHICH database it opens.
//
// WHICH DATABASE, in one rule: `DATABASE_URL` if it is set, otherwise an embedded
// PGlite database.
//
//   * DATABASE_URL set -- a Neon branch (or any Postgres). The deployed
//     configuration, reachable locally by exporting one variable.
//   * unset -- PGlite, Postgres compiled to WASM inside this process. Identical
//     SQL, no service, no account, no network. `COCKPIT_PGDATA` gives it a
//     directory so the data survives a restart; without one it is in memory and
//     every `npm run dev` starts from db/seed.sql.
//
// THE SAME VARIABLE ALSO DECIDES WHETHER AN EMPTY STORE MAY BE SEEDED, and one
// rule doing both jobs is deliberate rather than economical. `shouldAutoSeed` in
// db/store.ts refuses to fill an empty CONFIGURED database from db/seed.sql --
// the demo dataset is for the embedded store only -- and its header argues why
// that discriminator beats `VERCEL_ENV`. Nothing here passes `autoSeed`: this
// module is the production caller, and the production answer is the default.
// That is the whole audit, and it fits on this line.
//
// The e2e suite (playwright.config.ts) BLANKS both variables, so its server gets
// an in-memory database that lives and dies with the run -- committed seed data,
// no client names in a CI log, and nothing a developer's exported DATABASE_URL
// can redirect at production.
//
// ONE STORE, PINNED TO globalThis. An in-memory PGlite database IS its module
// instance: two copies of this module are two different databases, and the route
// handler and the layout would then disagree about what is stored. Next's dev
// server re-evaluates modules on every hot update, so a plain module-scope
// `let` is not a singleton there -- the global is.

import path from 'node:path';
import { cache } from 'react';
import { EMPTY_STORE_REMEDY, isEmptyStoreError, StateStore } from '../db/store.ts';
import type { AppState } from '../src/domain/types.ts';

/** `''` means "not set": playwright.config.ts blanks these rather than deleting them. */
const databaseUrl = process.env.DATABASE_URL || undefined;
const dataDirName = process.env.COCKPIT_PGDATA || undefined;

interface StoreHolder {
  __ufrmStateStore?: Promise<StateStore>;
}

const holder = globalThis as unknown as StoreHolder;

/**
 * The process-wide store, opened (and migrated, and seeded) at most once.
 *
 * A rejected promise is dropped rather than cached: a database that was down
 * when the first request arrived must not stay "down" for the life of the
 * process.
 */
export function stateStore(): Promise<StateStore> {
  holder.__ufrmStateStore ??= StateStore.open({
    databaseUrl,
    // path.resolve leaves an absolute COCKPIT_PGDATA alone, so the override takes
    // either a path relative to the project root or an absolute one (a temp dir).
    //
    // turbopackIgnore, and not optional: static analysis cannot see where this
    // path goes, so it concludes the whole project has to be traced into the
    // server output — and this repo's untraceable folder is `data/`, which holds
    // real client projects and real people's names. The directory is opened at
    // RUNTIME and is never a build input, so there is nothing here to trace.
    dataDir:
      dataDirName === undefined
        ? undefined
        : path.resolve(/*turbopackIgnore: true*/ process.cwd(), dataDirName),
  }).catch((e: unknown) => {
    holder.__ufrmStateStore = undefined;
    throw e;
  });
  return holder.__ufrmStateStore;
}

/**
 * What the root layout needs to render: the snapshot, or a reason it has none.
 *
 * Three outcomes, and the third is the point of this whole phase:
 *   * `data`  -- the store holds a snapshot. It is rendered directly; the browser
 *                makes no /api/state request at boot at all.
 *   * `empty` -- the store is reachable and holds nothing (db/seed.sql absent).
 *                The client seeds it from its own bundled seed on first write,
 *                exactly as it always has. REACHABLE ONLY ON THE EMBEDDED
 *                STORE now: an empty configured database does not get this far,
 *                because `StateStore.open` refuses it and lands in `error`
 *                below. That is not a narrowing of this branch so much as a
 *                statement of where it was always the right answer -- letting
 *                the browser's own bundled seed populate a real Postgres is the
 *                same act the seed refusal exists to stop, one layer up.
 *   * `error` -- the store could not be read, OR it is a configured database
 *                that is empty. The app does NOT render. Before this, a failed
 *                boot fetch silently switched the tab to per-browser
 *                localStorage and said nothing, so two people on a shared
 *                deployment could edit divergent copies for an afternoon.
 */
export type BootSnapshot =
  | { status: 'data'; data: AppState; revision: number }
  | { status: 'empty'; revision: number }
  /**
   * `remedy` is set only when the failure is one this repo AUTHORED a sentence
   * for -- today that is exactly one, `EMPTY_STORE_REMEDY`. It is rendered into
   * the page; a driver's message never is. See the catch below.
   */
  | { status: 'error'; reference: string; remedy?: string };

/**
 * `cache()` so this is once per request BY CONSTRUCTION rather than by
 * measurement. A snapshot is fourteen SELECTs and ~124 KB of JSON; the layout
 * looks like it renders once, and mostly does, but "mostly" is not a property to
 * rest a per-request database read on. React de-duplicates the call for the
 * lifetime of one request and no longer.
 */
export const readBootSnapshot = cache(async (): Promise<BootSnapshot> => {
  try {
    const store = await stateStore();
    if (!(await store.has())) return { status: 'empty', revision: await store.revision() };
    const { data, revision } = await store.read();
    return { status: 'data', data, revision };
  } catch (e) {
    // The message goes to the SERVER log and a reference goes to the page.
    //
    // Not symmetry for its own sake. A driver's failure message names the thing
    // it failed to reach — a Neon endpoint hostname, a role, a local path — and
    // this one is rendered in a page body, which is what ends up in a pasted
    // screenshot. Phase 3 puts auth in front of it; preview deployments happen
    // before Phase 3. And the previous version logged NOTHING, so a hosted boot
    // failure existed only on the screen of whoever hit it: the phase whose
    // whole thesis is "fail loudly" was failing silently on the server.
    const reference = Date.now().toString(36).toUpperCase();
    console.error(`[state] boot read failed (ref ${reference})`, e);
    // ONE EXCEPTION TO "ONLY A REFERENCE", and the reason it is not a hole in the
    // rule: EMPTY_STORE_REMEDY is a constant in db/store.ts that interpolates
    // nothing. It cannot name a host, a role, a password or a path, because it
    // does not have access to any -- EmptyStoreError is constructed with no
    // arguments. The rule the paragraph above states is "do not render what the
    // DRIVER wrote"; a sentence this repo wrote, saying which npm script loads
    // the data, is not that.
    //
    // It is also the only boot failure with an action a reader can take. A
    // reference alone would be actively unhelpful here: the server log would say
    // "the database is empty" and the page would say "quote this number", and
    // both readers are usually the same person.
    if (isEmptyStoreError(e)) return { status: 'error', reference, remedy: EMPTY_STORE_REMEDY };
    return { status: 'error', reference };
  }
});
