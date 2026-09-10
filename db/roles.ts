// The role table, as four statements.
//
// AUTH0 SAYS WHO YOU ARE; THIS SAYS WHAT YOU MAY DO. The two meet at the `sub`
// and nowhere else -- no email lookup, no name matching, no claim mapping. A
// `sub` is the only identifier Auth0 promises is stable and unique, and keying
// on anything else means a role silently follows an address rather than a
// person.
//
// UNDER `db/` RATHER THAN `server/`, and the import list is why: this module
// takes a `Queryable` and returns rows, exactly like db/snapshot.ts. It knows
// nothing about cookies, requests or Auth0, and server/auth/access.ts is what
// joins a session to a role. Being here also means db/portability.test.ts runs
// it under bare `node db/roles.ts` -- so no parameter properties, no enums, no
// path aliases, and the `.ts` extensions below are mandatory rather than a
// style.
//
// OUTSIDE THE SNAPSHOT, AND THAT IS THE ONE THING THAT COULD GO CATASTROPHICALLY
// WRONG. `writeSnapshot` in db/snapshot.ts DELETEs the fourteen tables in
// `CLEAR_ORDER` and re-inserts everything, on every save -- and this app
// autosaves. A role table caught in that list would drop every permission every
// few seconds, and the symptom would be "the admin panel keeps emptying",
// diagnosed as a UI bug. `app_user` is reference data owned by the migrations,
// exactly like `funding_source`, and db/snapshot.test.ts asserts CLEAR_ORDER's
// contents rather than leaving it to this comment.
//
// NO CACHE, AND THAT IS DELIBERATE. A role is read on every gated request, so
// caching it is the obvious optimisation -- and the cost of a stale cache here
// is that a demoted user keeps writing for as long as the entry lives. Demotion
// is the operation this table exists to make immediate. It is one indexed
// primary-key lookup against a database the same request is already going to
// read a snapshot from.

import type { Queryable } from './pg.ts';
import type { DbAppUser } from './rows.generated.ts';

/**
 * The three roles, weakest first, and the ORDER IS THE MEANING.
 *
 * `rankOf` below turns this array into a comparison, so "editor or better" is
 * an index test rather than a set of string equalities that someone has to
 * remember to extend. Adding a role is therefore one edit here plus whatever
 * the compiler then points at.
 */
export const ROLES = ['viewer', 'editor', 'admin'] as const;

export type Role = (typeof ROLES)[number];

/**
 * What a first sign-in gets.
 *
 * VIEWER, and it is the whole reason there is no invite flow to build: a person
 * Auth0 lets in can read the cockpit and change nothing, and an admin promotes
 * them. The alternative -- refuse anyone with no row -- means the first
 * administrator can never sign in, and every later user needs an out-of-band
 * step before they can even show up in the admin panel to be promoted.
 *
 * IT IS NOT "no role". A viewer gets the whole dataset: 23 client projects with
 * euro contract values and 15 named people. What stops that being a problem is
 * that Auth0 decides who reaches this point at all, and Auth0's free tier
 * invitation flow is the gate on that. Read the sentence again before widening
 * anything: default-viewer is only safe while the tenant admits nobody by
 * accident, which is why the tenant must have no self-service sign-up.
 */
export const DEFAULT_ROLE: Role = 'viewer';

/** Is this string one of the three? A type guard, so a database value narrows. */
export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

/**
 * Where a role sits in the ordering. Higher is more.
 *
 * `-1` for anything unrecognised, so an unknown value compares BELOW viewer and
 * therefore satisfies no requirement at all. That is the fail-closed direction:
 * a role column that somehow held `superuser` would grant nothing rather than
 * everything.
 */
export function rankOf(role: unknown): number {
  return isRole(role) ? ROLES.indexOf(role) : -1;
}

/** Does `role` meet or exceed `required`? The one comparison the app makes. */
export function atLeast(role: unknown, required: Role): boolean {
  return rankOf(role) >= rankOf(required);
}

/** One row of `app_user`, as the app reads it. */
export interface AppUser {
  readonly sub: string;
  readonly email: string | null;
  readonly role: Role;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly updatedBy: string | null;
}

/**
 * The row shape, GENERATED from `db/schema.sql` rather than written here.
 *
 * `scripts/gen-types.mjs` reads `information_schema.columns` and emits
 * `DbAppUser`, so adding, renaming or re-typing a column in the schema stops
 * `toAppUser` below compiling. A hand-written interface would agree with the
 * database only until somebody changed one of them.
 */
type AppUserRow = DbAppUser;

function toAppUser(row: AppUserRow): AppUser {
  return {
    sub: row.sub,
    email: row.email,
    // NARROWED, NOT CAST. The CHECK constraint means the database cannot hold
    // anything else -- but this code also runs against a database somebody
    // could have altered, and `role as Role` would let that through into an
    // `atLeast` comparison. `isRole` is one call and it fails closed.
    role: isRole(row.role) ? row.role : DEFAULT_ROLE,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  };
}

/**
 * The row for this `sub`, creating it as a viewer if this is a first sign-in.
 *
 * ONE STATEMENT, NOT A SELECT THEN AN INSERT. Two cold serverless invocations
 * for the same person arrive at once often enough to matter -- it is the same
 * race `bootstrap` in db/store.ts takes an advisory lock for -- and the loser of
 * a check-then-insert dies on the primary key. `ON CONFLICT DO UPDATE` with a
 * `RETURNING` makes it one atomic upsert that always returns a row, so there is
 * no lock to take and no branch to get wrong.
 *
 * THE CONFLICT PATH DOES NOT TOUCH `role`. That is the important line in the
 * statement below: an existing user's role survives every subsequent sign-in.
 * `DO NOTHING` would have been simpler and returns no row on conflict, which is
 * how this function would have silently answered `null` for every returning
 * user; `DO UPDATE SET email = ...` both refreshes the display value and
 * guarantees a row comes back.
 *
 * `updated_at` IS NOT TOUCHED EITHER, and that is not an oversight. It records
 * when the ROLE last changed, which is what an admin reading the panel wants to
 * know; bumping it on every sign-in would turn it into a last-seen timestamp
 * that looks like an authorisation change.
 */
export async function ensureAppUser(
  db: Queryable,
  sub: string,
  email: string | null,
  now: string = new Date().toISOString(),
): Promise<AppUser> {
  const rows = await db.query<AppUserRow>(
    `INSERT INTO app_user (sub, email, role, created_at, updated_at, updated_by)
          VALUES ($1, $2, $3, $4, $4, NULL)
     ON CONFLICT (sub) DO UPDATE SET email = EXCLUDED.email
       RETURNING sub, email, role, created_at, updated_at, updated_by`,
    [sub, email, DEFAULT_ROLE, now],
  );
  const row = rows[0];
  if (row === undefined) {
    // Unreachable: `DO UPDATE` always returns the row. Thrown rather than
    // defaulted, because a silent `DEFAULT_ROLE` here would be an authorisation
    // decision made by an error path.
    throw new Error('app_user upsert returned no row');
  }
  return toAppUser(row);
}

/** Every user, oldest first. The admin panel's only read. */
export async function listAppUsers(db: Queryable): Promise<AppUser[]> {
  const rows = await db.query<AppUserRow>(
    `SELECT sub, email, role, created_at, updated_at, updated_by
       FROM app_user ORDER BY created_at, sub`,
  );
  return rows.map(toAppUser);
}

/**
 * Change one user's role. Returns the updated row, or `null` if there is none.
 *
 * `null` RATHER THAN A THROW for a missing row, because "that user does not
 * exist" is a 404 the caller shapes, not an error. The one thing this must not
 * do is create the row: an admin typing a `sub` by hand into a panel that
 * upserts would grant a role to a person who has never signed in, and to a typo.
 *
 * REFUSES TO ACT ON AN UNKNOWN ROLE before it reaches SQL. The CHECK constraint
 * would refuse it too, as a 23514 -- but that arrives as a driver error whose
 * message names the constraint, and db/api.ts's redaction policy is built
 * around not sending those. A guard here makes it an ordinary refusal.
 */
export async function setAppUserRole(
  db: Queryable,
  sub: string,
  role: Role,
  updatedBy: string,
  now: string = new Date().toISOString(),
): Promise<AppUser | null> {
  if (!isRole(role)) throw new Error('not a role');
  const rows = await db.query<AppUserRow>(
    `UPDATE app_user SET role = $2, updated_at = $3, updated_by = $4
      WHERE sub = $1
      RETURNING sub, email, role, created_at, updated_at, updated_by`,
    [sub, role, now, updatedBy],
  );
  const row = rows[0];
  return row === undefined ? null : toAppUser(row);
}

/**
 * How many admins there are.
 *
 * The one query that exists for a rule rather than for a screen: an admin must
 * not be able to demote the last admin, because the result is a deployment
 * nobody can grant a role in and whose only remedy is a SQL console. Counted
 * inside the same transaction as the demotion -- see server/auth/access.ts --
 * so two admins demoting each other at once cannot both pass the check.
 */
export async function countAdmins(db: Queryable): Promise<number> {
  const rows = await db.query<{ n: string | number }>(
    `SELECT count(*) AS n FROM app_user WHERE role = 'admin'`,
  );
  // `count(*)` is `bigint`, which node-postgres returns as a STRING to avoid
  // losing precision past 2^53 and PGlite returns as a number. Both, because
  // this file runs against both drivers and a `=== 1` against `'1'` is false.
  return Number(rows[0]?.n ?? 0);
}
