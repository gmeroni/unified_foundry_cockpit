// Page grants for the current request, wired to this process's store.
//
// THE SAME SPLIT AS ./guard.ts AND ./module-guard.ts: ./page-access.ts decides
// from an access and a set of grants and knows nothing about where the store
// is; this file supplies the store and the request-scoped cache.
//
// CACHED PER RENDER, NOT LONGER. A cockpit page load asks for the grants in the
// layout (to decide whether the snapshot may be rendered, and to hint the nav)
// and again in the page; `cache()` makes that one query. A new request reads
// again, so narrowing a grant bites on the next click, as a revocation does.

import { cache } from 'react';
import type { PageGrants, PageId } from '../../db/pageAccess.ts';
import { UNAUTHENTICATED_ERROR } from './auth0.ts';
import type { Access } from './access.ts';
import { adminPageAccess, cockpitPageAccess, openStore } from './guard.ts';
import { timelinesPageAccess } from './module-guard.ts';
import { grantsOf, refusal, requirePage } from './page-access.ts';

/** The cockpit render's grants: one read however many components ask. */
export const cockpitPageGrants = cache(
  async (): Promise<PageGrants> => grantsOf(await cockpitPageAccess(), openStore),
);

/** The admin panel render's grants: to tell a person with pages from one waiting. */
export const adminPageGrants = cache(
  async (): Promise<PageGrants> => grantsOf(await adminPageAccess(), openStore),
);

/** The Timelines render's grants. */
export const timelinesPageGrants = cache(
  async (): Promise<PageGrants> => grantsOf(await timelinesPageAccess(), openStore),
);

export type GrantsGate =
  | { readonly ok: true; readonly grants: PageGrants }
  | { readonly ok: false; readonly response: Response };

/**
 * The grants for one API request, or the 503 when they cannot be read.
 *
 * A 503 AND NOT A THROW, for the reason `timelinesGate` gives: the access
 * itself was read a moment ago, so a failure here is the store going away
 * mid-request, and "try again shortly" is the true answer.
 */
export async function apiGrants(access: Access, where: string): Promise<GrantsGate> {
  try {
    return { ok: true, grants: await grantsOf(access, openStore) };
  } catch (error) {
    console.error(`[access] ${where}: page grant read failed:`, error);
    return {
      ok: false,
      response: new Response(JSON.stringify({ error: UNAUTHENTICATED_ERROR }), {
        status: 503,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          'Retry-After': '2',
        },
      }),
    };
  }
}

/**
 * An API route's page check: `null` to go on, or the response to send.
 *
 * ANONYMOUS AND THE OTHER REFUSALS ARE DECIDED BEFORE ANY GRANT IS READ, so a
 * stranger's request opens no store. A signed-in one reads its grants, and a
 * failed read is the 503 `apiGrants` explains.
 */
export async function requireApiPage(
  access: Access,
  page: PageId,
  need: 'view' | 'edit',
  where: string,
): Promise<Response | null> {
  if (access.status !== 'signed-in') return refusal(access);
  const gate = await apiGrants(access, where);
  if (!gate.ok) return gate.response;
  return requirePage(access, gate.grants, page, need);
}
