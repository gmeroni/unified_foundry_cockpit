// The admin panel's write logic, as functions a test can call.
//
// SPLIT FROM app/api/admin/users/route.ts FOR THE REASON db/api.ts IS SPLIT
// FROM app/api/state/route.ts: a route file is a Next file convention, so
// nothing can import it and nothing can call it, and "an admin cannot demote
// the last admin" is not a property worth having only inside a convention.
// Everything below takes its store and its actor as arguments.
//
// EVERY HANDLER TAKES THE ACTOR'S `sub`, NOT A BOOLEAN. The caller has already
// required `admin` -- `requireAccess(access, 'admin')` -- so this module does
// not re-check the role; what it needs from the caller is WHO, because
// `updated_by` is the only audit this table keeps and "an admin did it" is not
// an audit.
//
// THE LAST-ADMIN RULE IS NOT HERE. It is in db/roles.ts, inside the
// transaction that performs the change, because a guard evaluated in a
// different transaction from the write it guards is not a guard. This module's
// job is to turn `{ ok: false, reason: 'last-admin' }` into a 409.
//
// THE PROOF OF THAT IS IN db/concurrency.test.ts AND NOT IN db/roles.test.ts,
// and the correction is worth recording because this comment named the wrong
// file first. `roles.test.ts` runs on PGlite, which has one connection and
// holds its query queue for the duration of a transaction, so two demotions
// issued together cannot overlap there whatever the guard does -- measured:
// deleting `FOR UPDATE` leaves that file green. The real race needs a real
// Postgres, so it lives in the `TEST_DATABASE_URL`-gated suite whose tripwire
// makes a skip in CI a failure.
//
// NOTHING HERE LETS AN ADMIN ACT ON THEMSELVES BY A DIFFERENT ROUTE. The panel
// disables its own row as a courtesy; the rule that actually holds is the
// last-admin one, which does not care whose row it is. An admin who is not the
// last one MAY demote themselves -- that is a legitimate act (handing over) and
// refusing it would be paternalism, not security.

import {
  countAdmins,
  deleteAppUser,
  keySpaceOf,
  listAppUsers,
  readAppUser,
  setAppUserRevoked,
  setAppUserRole,
  wouldRemoveLastAdmin,
  type AdminChange,
  type AppUser,
} from '../../db/roles.ts';
import {
  ALL_EDIT,
  listPageGrants,
  NO_GRANTS,
  readPageGrants,
  setPageLevel,
  type PageGrants,
} from '../../db/pageAccess.ts';
import { parseAdminEdit, parseAdminTarget } from '../../db/adminWire.ts';
import { failureReference } from '../../db/reference.ts';
import type { PgDatabase } from '../../db/pg.ts';
import { deleteAuth0User, describeManagementFailure, type DeleteOptions } from './management.ts';

/**
 * The sentence a last-admin refusal carries.
 *
 * SAFE TO SAY OUT LOUD, unlike every other refusal in this app, and the
 * difference is worth stating: the caller is already an authenticated
 * administrator, so "you are the last one" tells them nothing they could not
 * work out from the panel they are looking at, and withholding it would make a
 * 409 indistinguishable from a bug.
 */
export const LAST_ADMIN_ERROR =
  'That change would leave this deployment with no administrator, so it was refused. ' +
  'Promote somebody else to admin first.';

/** The sentence a missing row carries. Also safe: an admin may know who is not in the table. */
export const NO_SUCH_USER_ERROR = 'There is no user with that identifier.';

/**
 * What a DELETE is told when Auth0 could not be reached.
 *
 * IT NAMES THE CONSEQUENCE AND THE ALTERNATIVE, AND NOTHING ABOUT THE TENANT.
 * `describeManagementFailure` produces the operator's version -- which variable
 * is unset, which grant is missing, which status Auth0 answered -- and that
 * goes to the server log against a reference. This is what the browser sees.
 */
export const DELETE_UNAVAILABLE_ERROR =
  'Nothing was deleted. This deployment cannot reach the Auth0 Management API, and deleting ' +
  'only the local record would let the account sign in again as a new pending user. ' +
  'Use Revoke instead: it takes effect on their next request and survives a re-login.';

function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra },
  });
}

/** One `AdminChange` to one HTTP answer, so the three write paths cannot answer differently. */
/**
 * One structured line per administrative change that took effect: who, on
 * whom, what. The table keeps only the LATEST `updated_by`, and a delete
 * leaves no row at all, so without this nothing answers "who made this person
 * an admin" after the fact. Same shape as db/api.ts's `state-write` line.
 * Identifiers only; never an email address.
 */
export function logAdminChange(actor: string, target: string, change: string): void {
  const entry = { event: 'admin-change', actor, target, change };
  console.info(`[admin] change ${JSON.stringify(entry)}`);
}

async function respondToChange(db: PgDatabase, change: AdminChange): Promise<Response> {
  if (change.ok) return json(200, { user: await listedUser(db, change.user) });
  switch (change.reason) {
    case 'no-such-user':
      return json(404, { error: NO_SUCH_USER_ERROR });
    case 'last-admin':
      // 409 rather than 403: the caller HAS the permission, the state of the
      // world is what refuses. That is the same distinction db/api.ts draws
      // between a stale `If-Match` (409) and no session (401).
      return json(409, { error: LAST_ADMIN_ERROR });
  }
}

/**
 * What a page edit on an administrator's row is told.
 *
 * REFUSED, NOT STORED. An admin holds edit on every page whatever the grant
 * table says (server/auth/page-access.ts), so a stored grant could change
 * nothing while they stay admin and would start to matter only on a later
 * demotion -- a grant nobody could see being made. Removing admin first makes
 * the grid show what they would really hold. It also covers an admin editing
 * their own row: the actor is always an admin.
 */
export const ADMIN_TARGET_PAGE_ERROR =
  'An admin can open and edit every page, so their page access cannot be set here. ' +
  'Nothing was changed. Remove admin first if they should keep only some pages.';

/**
 * A user as the panel lists them: the account, whether it administers, and
 * its level on every page.
 *
 * ADMINS SHOW EDIT EVERYWHERE, because that is what they hold whatever the
 * table says; everyone else shows the stored grants, and a page without a row
 * reads `none`. `admin` is its own field rather than `role === 'admin'` at
 * every reader, because `role` still carries the old viewer/editor values
 * (kept so the code on `main` keeps working against the shared database) and
 * nothing in the panel should read them.
 */
export type AdminListedUser = AppUser & {
  readonly admin: boolean;
  readonly pages: PageGrants;
};

export function withPages(
  users: readonly AppUser[],
  grants: ReadonlyMap<string, PageGrants>,
): AdminListedUser[] {
  return users.map((user) => {
    const admin = user.role === 'admin';
    return { ...user, admin, pages: admin ? ALL_EDIT : (grants.get(user.sub) ?? NO_GRANTS) };
  });
}

async function listedUser(db: PgDatabase, user: AppUser): Promise<AdminListedUser> {
  const grants = user.role === 'admin' ? ALL_EDIT : await readPageGrants(db, user.sub);
  return withPages([user], new Map([[user.sub, grants]]))[0]!;
}

/**
 * The store, as a PROVIDER rather than a store.
 *
 * THE SAME SHAPE db/api.ts's `handleStateRequest` TAKES, and for the sharper
 * of its two reasons: opening the database is work, and a request that is
 * going to be refused by the parser must not cause it. A handler handed an
 * already-open store cannot decline to open it -- the caller did that when it
 * wrote `await adminStore()` in the argument list.
 *
 * That is not hypothetical. `handleAdminPatch`'s docblock said "the body is
 * parsed before the store is touched" while `app/api/admin/users/route.ts`
 * evaluated `await adminStore()` first, so every malformed body opened a
 * database connection on its way to a 400. A comment asserting a property the
 * code did not have; app/api/admin/users/route.test.ts is what found it.
 */
export type AdminStoreProvider = () => Promise<PgDatabase>;

/** `GET /api/admin/users`. Every row, oldest first. */
export async function handleAdminList(openStore: AdminStoreProvider): Promise<Response> {
  const db = await openStore();
  const users = await listAppUsers(db);
  const grants = await listPageGrants(db);
  return json(200, { users: withPages(users, grants) });
}

/**
 * `PATCH /api/admin/users`. The target is in the BODY -- db/adminWire.ts says
 * why a `sub` must not travel in a URL.
 *
 * THE BODY IS PARSED BEFORE THE STORE IS TOUCHED, so a malformed edit costs no
 * transaction and no lock -- and so the 400 it produces is this app's sentence
 * rather than a driver's.
 */
export async function handleAdminPatch(
  openStore: AdminStoreProvider,
  actorSub: string,
  body: string,
): Promise<Response> {
  const parsed = parseAdminEdit(body);
  if (!parsed.ok) return json(400, { error: parsed.error });
  const { sub, edit } = parsed.request;

  // AFTER the parse, which is the whole point of the provider. See
  // `AdminStoreProvider`.
  const db = await openStore();

  if (edit.kind === 'revoked') {
    const change = await setAppUserRevoked(db, sub, edit.revoked, actorSub);
    if (change.ok) logAdminChange(actorSub, sub, `revoked=${edit.revoked}`);
    return respondToChange(db, change);
  }

  const target = await readAppUser(db, sub);
  if (target === null) return json(404, { error: NO_SUCH_USER_ERROR });

  if (edit.kind === 'page') {
    // The read above and the write below are separate statements, and a
    // promotion landing between them stores a grant on an admin. Harmless:
    // `grantsOf` ignores the table for an admin, and the row is what they
    // would hold on a later demotion -- which an admin just chose.
    if (target.role === 'admin') return json(409, { error: ADMIN_TARGET_PAGE_ERROR });
    const granted = await setPageLevel(db, sub, edit.page, edit.level, actorSub);
    if (!granted.ok) return json(404, { error: NO_SUCH_USER_ERROR });
    logAdminChange(actorSub, sub, `page:${edit.page}=${edit.level}`);
    return json(200, { user: await listedUser(db, target) });
  }

  // `admin: false` on somebody who is not one changes nothing, and must not
  // rewrite their `role`: a `viewer` or `editor` value is still what the code
  // on `main` reads against this same database until this branch ships.
  if (!edit.admin && target.role !== 'admin') {
    return json(200, { user: await listedUser(db, target) });
  }
  // A demoted admin becomes `pending`: from here on their page grants decide,
  // and an admin has none stored (migration 0012 backfills no rows for one).
  // The last-admin guard is inside `setAppUserRole`'s transaction.
  const change = await setAppUserRole(db, sub, edit.admin ? 'admin' : 'pending', actorSub);
  if (change.ok) logAdminChange(actorSub, sub, `admin=${edit.admin}`);
  return respondToChange(db, change);
}

/**
 * `DELETE /api/admin/users`. Auth0 first, then us -- and NOT atomic, which is
 * the honest version of a sentence that used to say "all-or-nothing".
 *
 * THE WINDOW, stated because a code review found the claim and the code
 * disagreeing: the pre-flight below passes, `deleteAuth0User` succeeds, a
 * concurrent demotion lands, and `deleteAppUser`'s own in-transaction guard
 * then answers `last-admin`. The Auth0 identity is gone and an admin row
 * remains that the panel cannot remove -- clicking again re-hits the same 409,
 * and recovery is `npm run role`. Two systems with no shared transaction
 * cannot be made atomic; what they can be is ordered so the SURVIVING state is
 * the visible one, which is what the ordering below buys.
 *
 * It is not covered by a test, and it is reachable only by two administrators
 * acting inside the same few milliseconds on a deployment with exactly two of
 * them. Recorded rather than fixed.
 *
 * THE ORDER IS THE WHOLE DESIGN, and server/auth/management.ts's header has the
 * asymmetry: deleting our row while the Auth0 user survives is a DEMOTION
 * wearing the word "delete", because the next sign-in recreates the row as
 * `pending` and the panel shows it as a new sign-up. So the outward-facing
 * call goes first and a failure stops everything.
 *
 * THE LAST-ADMIN GUARD RUNS FIRST, AND ONLY BECAUSE THE AUTH0 CALL IS
 * IRREVERSIBLE. Everywhere else in this module the guard lives inside the
 * transaction that performs the change, because a guard in a different
 * transaction is a race -- and that is still where the AUTHORITATIVE one is,
 * in `deleteAppUser`. The pre-flight below is a second, weaker check that
 * exists for one reason: without it, deleting the last admin would remove them
 * from Auth0 and THEN be refused, leaving an admin row whose identity can no
 * longer sign in and a deployment nobody can administer. Two checks, the
 * cheap-and-racy one before the irreversible call and the correct one inside
 * the write. `server/auth/admin-api.test.ts` drives both.
 */
export async function handleAdminDelete(
  openStore: AdminStoreProvider,
  body: string,
  options: DeleteOptions = {},
  actorSub: string | null = null,
): Promise<Response> {
  const parsed = parseAdminTarget(body);
  if (!parsed.ok) return json(400, { error: parsed.error });
  const sub = parsed.sub;

  // AFTER the parse, and before the irreversible Auth0 call. See
  // `AdminStoreProvider`.
  const db = await openStore();
  const target = await readAppUser(db, sub);
  if (target === null) return json(404, { error: NO_SUCH_USER_ERROR });
  // The pre-flight, counted in the target's own key space as the
  // authoritative check is. See the docblock: this is about not making an irreversible
  // call that a later, correct refusal cannot undo. `deleteAppUser` checks
  // again, inside its transaction, and that is the check that decides.
  if (
    wouldRemoveLastAdmin(
      target,
      { role: 'pending', revokedAt: null },
      await countAdmins(db, keySpaceOf(sub)),
    )
  ) {
    return json(409, { error: LAST_ADMIN_ERROR });
  }

  const removed = await deleteAuth0User(sub, options);
  if (!removed.ok) {
    const reference = failureReference();
    console.error(
      `[admin] delete refused (ref ${reference}): ${describeManagementFailure(removed)}`,
    );
    // 503, not 500: this is "come back when the deployment can do this", the
    // same shape db/api.ts answers for a contended lock. `Retry-After` is
    // deliberately absent -- waiting does not help, a configuration change
    // does, which is exactly the distinction db/api.ts draws for its
    // empty-store 503.
    return json(503, { error: DELETE_UNAVAILABLE_ERROR, reference });
  }

  const change = await deleteAppUser(db, sub);
  if (change.ok) {
    logAdminChange(actorSub ?? 'unknown', sub, 'delete');
    return json(200, { ok: true });
  }
  return respondToChange(db, change);
}
