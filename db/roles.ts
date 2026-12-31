// The role table, as a handful of statements.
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
// NO CACHE, AND THAT IS DELIBERATE -- it is what makes revocation bite on the
// NEXT REQUEST rather than the next login. A role is read on every gated
// request, so caching it is the obvious optimisation, and the cost of a stale
// cache is that a revoked colleague keeps reading client data for as long as the
// entry lives. The obvious wrong implementation is to decide at session issue,
// which leaves them working for the eight hours a session lasts.
// db/roles.test.ts and e2e/authz.spec.ts both pin the mid-session case.
// It is one indexed primary-key lookup against a database the same request is
// already going to read a snapshot from.
//
// -------------------------------------------------------------------------
// FOUR STATES, AND WHY THE FOURTH EXISTS
// -------------------------------------------------------------------------
//
// An earlier draft of this file had three roles and `DEFAULT_ROLE = 'viewer'`,
// with a comment saying that was "only safe while the tenant admits nobody by
// accident". The tenant admits everybody by design: the user asked for open
// self-registration, and production is a public URL. Those two facts and
// viewer-by-default cannot all three be true, because their conjunction is
// "any stranger on the internet registers a passkey and reads 23 client
// projects with euro contract values".
//
// So a first sign-in lands in `pending`, which satisfies NO requirement. The
// cost is that somebody has to be an admin before anybody can be promoted,
// which is what `COCKPIT_BOOTSTRAP_SUB` and `npm run role` are for.

import type { PgDatabase, Queryable } from './pg.ts';
import type { DbAppUser } from './rows.generated.ts';

/**
 * The four states, weakest first, and the ORDER IS THE MEANING.
 *
 * `rankOf` below turns this array into a comparison, so "editor or better" is
 * an index test rather than a set of string equalities that someone has to
 * remember to extend. Adding a role is therefore one edit here plus whatever
 * the compiler then points at.
 */
export const ROLES = ['pending', 'viewer', 'editor', 'admin'] as const;

export type Role = (typeof ROLES)[number];

/**
 * The roles a caller may REQUIRE. Every role except `pending`.
 *
 * A SEPARATE TYPE BECAUSE `requireAccess(access, 'pending')` WOULD COMPILE AND
 * MEAN NOTHING. `atLeast(role, 'pending')` is true for every recognised role,
 * so a guard written that way is a guard that admits everybody -- and it would
 * read, at the call site, exactly like a guard. Excluding `pending` from the
 * requirement type turns that mistake into a type error at the one place it
 * could be made. Nothing in this app requires `pending` and nothing should.
 */
export type Requirement = Exclude<Role, 'pending'>;

/**
 * What a first sign-in gets: NOTHING.
 *
 * `pending` is not a weak role, it is the absence of one. The user sees an
 * "awaiting approval" page, `/api/state` answers 403, and the six cockpit
 * pages redirect -- because `atLeast('pending', 'viewer')` is false and
 * `viewer` is the weakest thing any surface requires.
 *
 * THE ALTERNATIVE WAS `viewer`, AND IT WAS WRONG FOR ONE MEASURABLE REASON:
 * registration is open and the production URL is public, so `viewer` by default
 * is "the internet may read the client dataset". See the header.
 */
export const DEFAULT_ROLE: Role = 'pending';

/** Is this string one of the four? A type guard, so a database value narrows. */
export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

/**
 * Where a role sits in the ordering. Higher is more.
 *
 * `-1` for anything unrecognised, so an unknown value compares BELOW `pending`
 * and therefore satisfies no requirement at all. That is the fail-closed
 * direction: a role column that somehow held `superuser` would grant nothing
 * rather than everything.
 */
export function rankOf(role: unknown): number {
  return isRole(role) ? ROLES.indexOf(role) : -1;
}

/** Does `role` meet or exceed `required`? The one comparison the app makes. */
export function atLeast(role: unknown, required: Requirement): boolean {
  return rankOf(role) >= rankOf(required);
}

/** One row of `app_user`, as the app reads it. */
export interface AppUser {
  readonly sub: string;
  readonly email: string | null;
  /**
   * Whether the identity provider verified `email` (migration 0020). Display
   * evidence only: nothing authorises on it, or on `email`.
   */
  readonly emailVerified: boolean;
  readonly role: Role;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly updatedBy: string | null;
  /** When this identity last passed a session check, or `null` if never. */
  readonly lastSeenAt: string | null;
  /** When an admin revoked this identity, or `null`. See `isRevoked`. */
  readonly revokedAt: string | null;
}

/**
 * Has this identity been revoked?
 *
 * A FUNCTION AND NOT AN INLINE `!== null`, because it is the second of the two
 * independent reasons a stranger is refused, and the one that is easy to forget
 * at a new call site. One named predicate is greppable; `user.revokedAt !== null`
 * scattered through four files is not.
 */
export function isRevoked(user: AppUser): boolean {
  return user.revokedAt !== null;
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

/** Every column, in one place, so the four statements below cannot select different shapes. */
const COLUMNS =
  'sub, email, role, created_at, updated_at, updated_by, last_seen_at, revoked_at, email_verified';

function toAppUser(row: AppUserRow): AppUser {
  return {
    sub: row.sub,
    email: row.email,
    // `=== true`: PGlite and node-postgres both hand back a boolean, and
    // anything else is read as the safe answer, unverified.
    emailVerified: row.email_verified === true,
    // NARROWED, NOT CAST, AND NARROWED DOWNWARDS. The CHECK constraint means
    // the database cannot hold anything else -- but this code also runs against
    // a database somebody could have altered, and `role as Role` would let that
    // through into an `atLeast` comparison. `isRole` is one call, and the value
    // it falls back to is `pending`, which grants nothing.
    role: isRole(row.role) ? row.role : DEFAULT_ROLE,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
    lastSeenAt: row.last_seen_at,
    revokedAt: row.revoked_at,
  };
}

/**
 * The `sub` that becomes an admin at row creation, or `null`.
 *
 * READ FROM THE ENVIRONMENT, THROUGH STATIC PROPERTY ACCESS, and trimmed. An
 * empty or whitespace-only value is `null` rather than a `sub` of `''`, because
 * `''` would otherwise be compared against every incoming `sub` and the
 * comparison would be meaningless rather than false.
 *
 * WHY AN ENV VAR AND NOT "THE FIRST USER WINS". On a public URL with open
 * registration, first-user-wins is a race an attacker can win: they need only
 * register before the intended owner does. An env var names the winner in
 * advance, is set by whoever controls the deployment, and cannot be raced.
 *
 * WHAT HAPPENS IF IT IS UNSET: every user is `pending`, including the first, so
 * nobody can approve anybody and the deployment has no admin. That is the SAFE
 * failure -- a locked door rather than an open one -- and the remedy is
 * `npm run role`, which writes the row directly. README.md says so.
 *
 * WHAT HAPPENS IF IT IS WRONG (a typo, or the `sub` of an identity that never
 * signs in): exactly the same as unset. It grants admin to nobody, because it is
 * only ever compared for equality against a `sub` Auth0 minted.
 */
export function bootstrapSubFromEnv(): string | null {
  const value = process.env.COCKPIT_BOOTSTRAP_SUB;
  if (value === undefined) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/** What `ensureAppUser` needs beyond the identity. Defaults are the production ones. */
export interface EnsureOptions {
  /** ISO 8601. Injected so a test can pin `created_at` and `last_seen_at`. */
  readonly now?: string;
  /** The identity that becomes an admin AT CREATION. See `bootstrapSubFromEnv`. */
  readonly bootstrapSub?: string | null;
  /**
   * Whether the identity provider verified `email`, from the session's
   * `email_verified` claim. Absent means unverified. Stored with the address it
   * describes, and kept with the stored address when the session carries none.
   */
  readonly emailVerified?: boolean;
}

/**
 * The row for this `sub`, creating it as `pending` if this is a first sign-in,
 * and stamping `last_seen_at` either way.
 *
 * ONE STATEMENT, NOT A SELECT THEN AN INSERT. Two cold serverless invocations
 * for the same person arrive at once often enough to matter -- it is the same
 * race `bootstrap` in db/store.ts takes an advisory lock for -- and the loser of
 * a check-then-insert dies on the primary key. `ON CONFLICT DO UPDATE` with a
 * `RETURNING` makes it one atomic upsert that always returns a row, so there is
 * no lock to take and no branch to get wrong.
 *
 * THE CONFLICT PATH DOES NOT TOUCH `role`, AND DOES NOT TOUCH `revoked_at`.
 * Those are the two important lines in the statement below. An existing user's
 * role survives every subsequent sign-in -- otherwise every admin would be
 * demoted to `pending` on their next click -- and so does their revocation,
 * which is what stops "sign out and back in" being a way around being revoked.
 *
 * `updated_at` IS NOT TOUCHED EITHER, and that is not an oversight. It records
 * when the ROLE last changed, which is what an admin reading the panel wants to
 * know; bumping it on every sign-in would turn it into a last-seen timestamp
 * that looks like an authorisation change. `last_seen_at` is the column for
 * that, and it IS bumped.
 *
 * `email_verified` TRAVELS WITH `email`. The flag describes the address, so it
 * is replaced whenever the address is, and kept (with the stored address) when
 * the session carries none. A flag without an address is stored as false.
 *
 * THE BOOTSTRAP IS IN THE `VALUES` LIST AND NOWHERE ELSE. `$3` is computed
 * here, in TypeScript, and only reaches the INSERT branch -- so the env var
 * cannot re-promote an admin somebody deliberately demoted, and cannot
 * un-revoke anybody. "Checked at row creation" is a property of the statement,
 * not of a comment: db/roles.test.ts demotes the bootstrap identity, signs it
 * in again, and asserts it stays demoted.
 *
 * AND ONLY WHILE THAT TENANT HAS NO ADMIN ROW AT ALL. Deleting a row is the one
 * act after which the INSERT branch runs again, and deleting an Auth0 user
 * does not end this app's own session cookie. So without this condition, an
 * admin who deleted the bootstrap identity would see it re-inserted as an
 * admin on that person's next request. The bootstrap exists to make the FIRST
 * admin; once its key space holds an admin row, revoked or not, it has done
 * that, and a re-created row is `pending` like anyone else's.
 */
export async function ensureAppUser(
  db: Queryable,
  sub: string,
  email: string | null,
  options: EnsureOptions = {},
): Promise<AppUser> {
  const now = options.now ?? new Date().toISOString();
  const bootstrapSub =
    options.bootstrapSub === undefined ? bootstrapSubFromEnv() : options.bootstrapSub;
  const initialRole: Role = bootstrapSub !== null && bootstrapSub === sub ? 'admin' : DEFAULT_ROLE;

  // `$3` is 'admin' only for the bootstrap identity, and even then only while
  // its key space holds no admin row at all, revoked ones included. See the
  // docblock: the row of a deleted bootstrap admin must not come back as admin.
  const rows = await db.query<AppUserRow>(
    `INSERT INTO app_user (sub, email, role, created_at, updated_at, updated_by, last_seen_at, revoked_at, email_verified)
          VALUES ($1, $2,
                  CASE WHEN $3 = 'admin' AND NOT EXISTS (
                         SELECT 1 FROM app_user WHERE role = 'admin' AND ${KEY_SPACE_SQL} = $5
                       ) THEN 'admin' ELSE '${DEFAULT_ROLE}' END,
                  $4, $4, NULL, $4, NULL, $6)
     ON CONFLICT (sub) DO UPDATE SET email = COALESCE(EXCLUDED.email, app_user.email),
                                     email_verified = CASE WHEN EXCLUDED.email IS NULL
                                                           THEN app_user.email_verified
                                                           ELSE EXCLUDED.email_verified END,
                                     last_seen_at = EXCLUDED.last_seen_at
       RETURNING ${COLUMNS}`,
    [
      sub,
      email,
      initialRole,
      now,
      keySpaceOf(sub),
      email !== null && options.emailVerified === true,
    ],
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
    `SELECT ${COLUMNS} FROM app_user ORDER BY created_at, sub`,
  );
  return rows.map(toAppUser);
}

/** One user by `sub`, or `null`. Used by the panel's write paths to answer 404. */
export async function readAppUser(db: Queryable, sub: string): Promise<AppUser | null> {
  const rows = await db.query<AppUserRow>(`SELECT ${COLUMNS} FROM app_user WHERE sub = $1`, [sub]);
  const row = rows[0];
  return row === undefined ? null : toAppUser(row);
}

/**
 * Why an administrative change was refused, or `null` for the row it produced.
 *
 * A DISCRIMINATED UNION RATHER THAN A THROW, because "no such user" and "that
 * would remove the last admin" are both ordinary answers the panel renders --
 * a 404 and a 409 -- and neither is an error the redaction policy should be
 * turning into a reference number.
 */
export type AdminChange =
  | { readonly ok: true; readonly user: AppUser }
  /** No row for that `sub`. Nothing was created; see `setAppUserRole`. */
  | { readonly ok: false; readonly reason: 'no-such-user' }
  /** The change would have left the deployment with no administrator. */
  | { readonly ok: false; readonly reason: 'last-admin' };

/**
 * Which tenant's key space an `app_user` key belongs to: `''` for a bare Auth0
 * `sub` (production), the tenant hostname for a namespaced preview key.
 *
 * server/auth/identity.ts mints the keys and argues why the two spaces cannot
 * meet: nothing before the first `|` of a real `sub` contains a dot, and a
 * namespaced key always starts with a hostname, which always does. That module
 * imports from server code; this one is the database layer, so the rule is
 * restated here as a pure function of the key, with no environment read.
 *
 * WHY THE ADMIN RULES NEED IT. Production and Preview share this table, so
 * "the last administrator" has to mean the last one who can sign in to the
 * SAME deployment. Counting a preview tenant's admin would let production
 * demote its own last admin, and the other way round.
 * `KEY_SPACE_SQL` below is the same rule in SQL; db/roles.test.ts holds the two
 * to the same table of cases.
 */
export function keySpaceOf(key: string): string {
  const head = key.split('|', 1)[0] ?? '';
  return head.includes('.') ? head : '';
}

/** `keySpaceOf(sub)`, as a SQL expression over `app_user.sub`. */
const KEY_SPACE_SQL = `CASE WHEN strpos(split_part(sub, '|', 1), '.') > 0 THEN split_part(sub, '|', 1) ELSE '' END`;

/**
 * How many identities can still administer this deployment.
 *
 * REVOKED ADMINS DO NOT COUNT, and that is the whole reason this is not
 * `count(*) WHERE role = 'admin'`. A revoked admin cannot sign in to anything,
 * so counting them as an administrator is how the last-admin guard is talked
 * into permitting the demotion that locks everyone out.
 *
 * `FOR UPDATE` ON THE ROWS RATHER THAN `count(*)`. Postgres refuses `FOR
 * UPDATE` with an aggregate, and an unlocked `count(*)` under READ COMMITTED is
 * exactly the race this guard exists to lose: two admins demoting each other at
 * the same moment both read 2, both pass, and the deployment ends with zero.
 * Selecting the admin rows locks them, so the second transaction blocks until
 * the first commits and then re-reads a count of 1. The caller must be inside
 * `transact`; `countAdminsForUpdate` is not exported for casual use.
 *
 * COUNTED PER KEY SPACE, LOCKED ACROSS ALL OF THEM. Only the target's tenant
 * counts (`keySpaceOf`), but every usable admin row is locked, so the queue
 * the paragraph above relies on is still one queue.
 */
async function countAdminsForUpdate(tx: Queryable, space: string): Promise<number> {
  const rows = await tx.query<{ sub: string }>(
    `SELECT sub FROM app_user WHERE role = 'admin' AND revoked_at IS NULL FOR UPDATE`,
  );
  return rows.filter((row) => keySpaceOf(row.sub) === space).length;
}

/**
 * How many identities can still administer this deployment. Read-only.
 *
 * The unlocked read, for display, for the delete pre-flight and for tests.
 * Every DECISION uses the locking one above, inside a transaction. Without
 * `space` it counts every tenant's admins (`npm run role list`'s total); with
 * one, only the admins of that key space (`keySpaceOf`).
 */
export async function countAdmins(db: Queryable, space?: string): Promise<number> {
  const rows = await db.query<{ n: string | number }>(
    space === undefined
      ? `SELECT count(*) AS n FROM app_user WHERE role = 'admin' AND revoked_at IS NULL`
      : `SELECT count(*) AS n FROM app_user
          WHERE role = 'admin' AND revoked_at IS NULL AND ${KEY_SPACE_SQL} = $1`,
    space === undefined ? [] : [space],
  );
  // `count(*)` is `bigint`, which node-postgres returns as a STRING to avoid
  // losing precision past 2^53 and PGlite returns as a number. Both, because
  // this file runs against both drivers and a `=== 1` against `'1'` is false.
  return Number(rows[0]?.n ?? 0);
}

/**
 * Would this change remove the last administrator?
 *
 * PURE, so the rule can be enumerated by a test without a database. `before` is
 * the row as it stands, `after` is what it would become, and `admins` is the
 * count of unrevoked admins INCLUDING `before` if it is one.
 *
 * The rule is one sentence: a change that stops an identity being a usable
 * admin is refused when it is the only usable admin left. Promotions, changes
 * to somebody who is not an admin, and no-ops all pass.
 */
export function wouldRemoveLastAdmin(
  before: { role: Role; revokedAt: string | null },
  after: { role: Role; revokedAt: string | null },
  admins: number,
): boolean {
  const wasAdmin = before.role === 'admin' && before.revokedAt === null;
  const isAdmin = after.role === 'admin' && after.revokedAt === null;
  return wasAdmin && !isAdmin && admins <= 1;
}

/**
 * Change one user's role, refusing to remove the last administrator.
 *
 * IT MUST NOT CREATE THE ROW. An admin typing a `sub` by hand into a panel that
 * upserts would grant a role to a person who has never signed in, and to a typo.
 *
 * REFUSES AN UNKNOWN ROLE BEFORE IT REACHES SQL. The CHECK constraint would
 * refuse it too, as a 23514 -- but that arrives as a driver error whose message
 * names the constraint, and db/api.ts's redaction policy is built around not
 * sending those. A guard here makes it an ordinary refusal.
 *
 * ONE TRANSACTION, and the read that decides is `SELECT ... FOR UPDATE`. See
 * `countAdminsForUpdate`: the guard is worthless if two admins can pass it
 * concurrently, and that is precisely the case a comment claiming "counted
 * inside the same transaction" used to assert without one.
 */
export async function setAppUserRole(
  db: PgDatabase,
  sub: string,
  role: Role,
  updatedBy: string,
  now: string = new Date().toISOString(),
): Promise<AdminChange> {
  if (!isRole(role)) throw new Error('not a role');
  return db.transact(async (tx) => {
    const admins = await countAdminsForUpdate(tx, keySpaceOf(sub));
    const before = await readAppUser(tx, sub);
    if (before === null) return { ok: false, reason: 'no-such-user' };
    if (wouldRemoveLastAdmin(before, { role, revokedAt: before.revokedAt }, admins)) {
      return { ok: false, reason: 'last-admin' };
    }
    const rows = await tx.query<AppUserRow>(
      `UPDATE app_user SET role = $2, updated_at = $3, updated_by = $4
        WHERE sub = $1
        RETURNING ${COLUMNS}`,
      [sub, role, now, updatedBy],
    );
    const row = rows[0];
    if (row === undefined) return { ok: false, reason: 'no-such-user' };
    return { ok: true, user: toAppUser(row) };
  });
}

/**
 * Revoke, or restore, one identity.
 *
 * REVOCATION IS NOT DELETION AND NOT DEMOTION. The row stays, so the panel can
 * still show who it was and when they were shut off; the role stays, so
 * restoring somebody puts them back where they were rather than at `pending`;
 * and `ensureAppUser`'s conflict path does not clear `revoked_at`, so signing
 * out and back in does not undo it.
 *
 * IT BITES ON THE NEXT REQUEST. Nothing caches a role, so the very next
 * request a revoked session makes reads `revoked_at IS NOT NULL` and is
 * refused -- not the next login, which is the implementation that would leave a
 * revoked colleague working for the eight hours a session lasts.
 *
 * `updated_at`/`updated_by` MOVE, because revocation IS an authorisation
 * change -- unlike a sign-in, which only moves `last_seen_at`.
 */
export async function setAppUserRevoked(
  db: PgDatabase,
  sub: string,
  revoked: boolean,
  updatedBy: string,
  now: string = new Date().toISOString(),
): Promise<AdminChange> {
  return db.transact(async (tx) => {
    const admins = await countAdminsForUpdate(tx, keySpaceOf(sub));
    const before = await readAppUser(tx, sub);
    if (before === null) return { ok: false, reason: 'no-such-user' };
    const revokedAt = revoked ? now : null;
    if (wouldRemoveLastAdmin(before, { role: before.role, revokedAt }, admins)) {
      return { ok: false, reason: 'last-admin' };
    }
    const rows = await tx.query<AppUserRow>(
      `UPDATE app_user SET revoked_at = $2, updated_at = $3, updated_by = $4
        WHERE sub = $1
        RETURNING ${COLUMNS}`,
      [sub, revokedAt, now, updatedBy],
    );
    const row = rows[0];
    if (row === undefined) return { ok: false, reason: 'no-such-user' };
    return { ok: true, user: toAppUser(row) };
  });
}

/**
 * Remove one user's row entirely.
 *
 * THIS IS HALF OF A DELETE AND MUST NOT BE CALLED ALONE. Deleting only this row
 * leaves the Auth0 user intact, and their next sign-in inserts a fresh
 * `pending` row -- which is a demotion wearing the word "delete".
 * server/auth/management.ts removes the Auth0 user FIRST and only then calls
 * this; app/api/admin/users/route.ts is the only caller and refuses the
 * whole operation when Auth0 cannot be reached.
 *
 * The last-admin guard applies here too, and for the sharper version of the
 * same reason: a deleted admin cannot be restored from the panel at all.
 */
export async function deleteAppUser(
  db: PgDatabase,
  sub: string,
  now: string = new Date().toISOString(),
): Promise<AdminChange> {
  return db.transact(async (tx) => {
    const admins = await countAdminsForUpdate(tx, keySpaceOf(sub));
    const before = await readAppUser(tx, sub);
    if (before === null) return { ok: false, reason: 'no-such-user' };
    // Deleting is "after" with no role at all. `pending` is the weakest thing
    // the type allows and is equivalent here: what the guard tests is whether
    // `before` was the last usable admin.
    if (wouldRemoveLastAdmin(before, { role: 'pending', revokedAt: now }, admins)) {
      return { ok: false, reason: 'last-admin' };
    }
    await tx.query('DELETE FROM app_user WHERE sub = $1', [sub]);
    return { ok: true, user: before };
  });
}
