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
  listAppUsers,
  readAppUser,
  setAppUserRevoked,
  setAppUserRole,
  wouldRemoveLastAdmin,
  type AdminChange,
  type AppUser,
} from '../../db/roles.ts';
import { listModuleGrants, setModuleLevel, type ModuleLevel } from '../../db/modules.ts';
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
function respondToChange(change: AdminChange): Response {
  if (change.ok) return json(200, { user: change.user });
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
 * What a change to your OWN Timelines level is told.
 *
 * REFUSED, NOT IGNORED. An admin holds write on every module whatever the grant
 * table says (server/auth/module-access.ts), so a self-grant could change
 * nothing today and would only start to matter if the admin were later demoted
 * -- a grant made by the person it benefits. Another admin can make that grant.
 */
export const OWN_TIMELINES_ERROR =
  'Your own Project Planning level cannot be changed here: an admin already has write access on ' +
  'every module. Nothing was changed. Ask another admin if you need a specific grant kept.';

/**
 * A user as the panel lists them: the account plus its Timelines level.
 *
 * ADMINS SHOW `write`, because that is what they hold whatever the table says;
 * everyone else shows the stored grant, and an absent row reads `none`.
 */
export type AdminListedUser = AppUser & { readonly timelines: ModuleLevel };

export function withTimelines(
  users: readonly AppUser[],
  grants: ReadonlyMap<string, ModuleLevel>,
): AdminListedUser[] {
  return users.map((user) => ({
    ...user,
    timelines: user.role === 'admin' ? 'write' : (grants.get(user.sub) ?? 'none'),
  }));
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
  const grants = await listModuleGrants(db, 'timelines');
  return json(200, { users: withTimelines(users, grants) });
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

  // A module grant to yourself is refused before the store is opened.
  if (edit.kind === 'timelines' && sub === actorSub) {
    return json(400, { error: OWN_TIMELINES_ERROR });
  }

  // AFTER the parse, which is the whole point of the provider. See
  // `AdminStoreProvider`.
  const db = await openStore();
  if (edit.kind === 'timelines') {
    const granted = await setModuleLevel(db, sub, 'timelines', edit.level, actorSub);
    if (!granted.ok) return json(404, { error: NO_SUCH_USER_ERROR });
    const user = await readAppUser(db, sub);
    if (user === null) return json(404, { error: NO_SUCH_USER_ERROR });
    return json(200, { user: withTimelines([user], new Map([[sub, granted.level]]))[0] });
  }
  const change =
    edit.kind === 'role'
      ? await setAppUserRole(db, sub, edit.role, actorSub)
      : await setAppUserRevoked(db, sub, edit.revoked, actorSub);

  return respondToChange(change);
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
): Promise<Response> {
  const parsed = parseAdminTarget(body);
  if (!parsed.ok) return json(400, { error: parsed.error });
  const sub = parsed.sub;

  // AFTER the parse, and before the irreversible Auth0 call. See
  // `AdminStoreProvider`.
  const db = await openStore();
  const target = await readAppUser(db, sub);
  if (target === null) return json(404, { error: NO_SUCH_USER_ERROR });
  // The pre-flight. See the docblock: this is about not making an irreversible
  // call that a later, correct refusal cannot undo. `deleteAppUser` checks
  // again, inside its transaction, and that is the check that decides.
  if (wouldRemoveLastAdmin(target, { role: 'pending', revokedAt: null }, await countAdmins(db))) {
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
  if (change.ok) return json(200, { ok: true });
  return respondToChange(change);
}
