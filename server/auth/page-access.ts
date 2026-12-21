/**
 * Page-level authorisation: may this request view or edit this page?
 *
 * BESIDE ./access.ts, NOT INSIDE IT. ./access.ts still answers "who is this,
 * and are they here at all" (anonymous, wrong method, revoked, unavailable,
 * signed in). This file answers the one question every surface asks after
 * that, from the per-page grants in db/pageAccess.ts. The role is read for one
 * thing only: `admin`, who holds `edit` on every page.
 *
 * THE RULE.
 *   * Admin role                -> edit on every page, whatever the table says.
 *   * Signed in, any other role -> the stored grants (absent = none). The role's
 *     name no longer means anything: a `viewer` with no grants has none, and a
 *     `pending` account with grants uses them.
 *   * Revoked, anonymous, wrong method, unavailable -> nothing.
 *
 * READ PER REQUEST. Nothing caches a grant, so narrowing one bites on the next
 * request, as revoking does.
 *
 * ONE REFUSAL BODY. A refusal here answers exactly as requireAccess does -- the
 * same statuses, the same single sentence -- so a client cannot tell a missing
 * page from a missing role or a revocation.
 *
 * THE SNAPSHOT IS ONE DOCUMENT, AND THE ADMIN PAGE SAYS SO. Every Financials
 * page boots from the same AppState (app/(cockpit)/layout.tsx renders it into
 * the page, GET /api/state returns it), so View on any one of them puts every
 * Financials figure in the browser. Delivery Monitor does not: it reads its own
 * feed (GET /api/monitor, server/monitor.ts), which carries no rate, euro or person.
 * `readsSnapshot` is that fact as a function; the page grant decides what is
 * SHOWN and what may be SAVED, not what is sent.
 */

import {
  ALL_EDIT,
  NO_GRANTS,
  openablePages,
  pageAtLeast,
  readPageGrants,
  readsSnapshot as grantsReadSnapshot,
  type PageGrants,
  type PageId,
  type PageLevel,
} from '../../db/pageAccess.ts';
import { NO_ACCESS_PATH, UNAUTHENTICATED_ERROR } from './auth0.ts';
import {
  accessStatusCode,
  pageOutcome,
  type Access,
  type PageOutcome,
  type StoreProvider,
} from './access.ts';

/** True for a signed-in admin. Revoked admins are not admins. */
export function isAdmin(access: Access): boolean {
  return access.status === 'signed-in' && access.user.role === 'admin';
}

/** The grants this access holds. Reads the table only for a signed-in non-admin. */
export async function grantsOf(access: Access, openStore: StoreProvider): Promise<PageGrants> {
  if (access.status !== 'signed-in') return NO_GRANTS;
  if (access.user.role === 'admin') return ALL_EDIT;
  const { db } = await openStore();
  return readPageGrants(db, access.user.sub);
}

/** Does this access hold at least `need` on `page`? False for every refusal. */
export function mayOpen(
  access: Access,
  grants: PageGrants,
  page: PageId,
  need: PageLevel,
): boolean {
  return access.status === 'signed-in' && pageAtLeast(grants[page], need);
}

/**
 * May this access receive the AppState snapshot: View on any Financials page.
 * Delivery Monitor and Project Planning never need it.
 */
export function readsSnapshot(access: Access, grants: PageGrants): boolean {
  return access.status === 'signed-in' && grantsReadSnapshot(grants);
}

/** The 401/403/503 refusal, shaped exactly like requireAccess's. */
export function refusal(access: Access): Response {
  const status = access.status === 'signed-in' ? 403 : accessStatusCode(access);
  return new Response(JSON.stringify({ error: UNAUTHENTICATED_ERROR }), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...(status === 503 ? { 'Retry-After': '2' } : {}),
    },
  });
}

/** `null` when the request may proceed on `page` at `need`; the refusal Response when not. */
export function requirePage(
  access: Access,
  grants: PageGrants,
  page: PageId,
  need: Exclude<PageLevel, 'none'>,
): Response | null {
  return mayOpen(access, grants, page, need) ? null : refusal(access);
}

/**
 * The page-side decision.
 *
 * THE NON-SIGNED-IN BRANCHES ARE ./access.ts's, NOT A COPY. `pageOutcome`
 * decides anonymous, wrong-method, revoked and unavailable without reading its
 * requirement, so this hands those to it and owns only the signed-in branch.
 * Where a stranger is sent stays decided in one place.
 *
 * SIGNED IN: allowed with the grant. Without it, a person who can open NOTHING
 * is sent to /no-access ("waiting for access", their identifier); a person who
 * can open other pages is refused in place, because they have been let in and
 * a page about approval would be a lie.
 */
export function pageAccessOutcome(
  access: Access,
  grants: PageGrants,
  page: PageId,
  need: Exclude<PageLevel, 'none'>,
): PageOutcome {
  if (access.status !== 'signed-in') return pageOutcome(access, 'admin');
  if (pageAtLeast(grants[page], need)) return { kind: 'allow', user: access.user };
  return openablePages(grants).length > 0
    ? { kind: 'forbidden' }
    : { kind: 'redirect', to: NO_ACCESS_PATH };
}

/**
 * The admin panel's decision, on the same terms as a page's.
 *
 * NOT `pageOutcome(access, 'admin')`, which ranks the role column: a person
 * granted pages one by one still has role `pending` (only `admin` is written
 * now), so that would send everybody with a grant to the waiting page. An admin
 * is allowed; anyone else who can open a page is refused in place; anyone who
 * can open nothing is sent to /no-access.
 */
export function adminAccessOutcome(access: Access, grants: PageGrants): PageOutcome {
  if (access.status !== 'signed-in') return pageOutcome(access, 'admin');
  if (isAdmin(access)) return { kind: 'allow', user: access.user };
  return openablePages(grants).length > 0
    ? { kind: 'forbidden' }
    : { kind: 'redirect', to: NO_ACCESS_PATH };
}
