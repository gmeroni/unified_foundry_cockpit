// The one place the app's surfaces get an access decision, wired to this
// process's store.
//
// ./access.ts IS PURE OF THE APPLICATION: it takes a store provider and a
// request and answers. This file supplies the provider -- server/state.ts's
// process-wide `StateStore` -- so that no page, no route handler and no Server
// Component has to know how the store is opened in order to check a role. One
// wiring, six call sites.
//
// WHY THE WIRING IS NOT IN ./access.ts. That module is unit-tested against a
// PGlite database created by the test, and importing server/state.ts would drag
// `process.env.DATABASE_URL`, the globalThis singleton and the auto-seed policy
// into every one of those tests. The seam is one function.
//
// TWO ENTRY POINTS, BECAUSE `cache()` HAS A SCOPE. `cockpitPageAccess` is
// wrapped in React's request-scoped cache, which is what stops six checks on
// one page load being six round trips -- but that cache only exists inside a
// render. A Route Handler is not a render, so `apiAccess` takes the request it
// was handed and reads once, which is all it needs.

import type { NextRequest } from 'next/server';
import { stateStore } from '../state.ts';
import {
  currentAccess,
  makeCachedPageAccess,
  type Access,
  type StoreProvider,
} from './access.ts';

/**
 * The store, as ./access.ts wants it.
 *
 * `StateStore.db` is a `PgDatabase`, which is a `Queryable` -- the narrower type
 * is deliberate: db/roles.ts's read path must not be handed something it could
 * run a migration or a `DELETE FROM project` with. The write paths take the
 * full `PgDatabase` explicitly, because the last-admin guard needs a
 * transaction.
 */
export const openStore: StoreProvider = async () => ({ db: (await stateStore()).db });

/** The full store, for the admin panel's write paths, which need `transact`. */
export async function adminStore(): Promise<Awaited<ReturnType<typeof stateStore>>['db']> {
  return (await stateStore()).db;
}

/**
 * The access for the current RENDER, read once no matter how many components
 * ask.
 *
 * SIX CALLERS ON ONE PAGE LOAD: app/(cockpit)/layout.tsx and each of the five
 * pages. Without `cache()` that is six `SELECT`s and six `UPDATE`s of
 * `last_seen_at` for one navigation. With it, one -- and still one per REQUEST,
 * which is what makes a revocation land on the next click rather than the next
 * login.
 */
export const cockpitPageAccess = makeCachedPageAccess(openStore, 'cockpit page');

/** The same, for the admin panel's pages. A separate label so the log says which surface. */
export const adminPageAccess = makeCachedPageAccess(openStore, 'admin page');

/** The access for one API request. No cache: a Route Handler is not a render. */
export function apiAccess(request: NextRequest, where: string): Promise<Access> {
  return currentAccess(request, openStore, where);
}
