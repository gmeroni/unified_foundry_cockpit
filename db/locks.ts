// Every advisory lock this store takes, and the BOUNDED wait each one takes it
// with.
//
// One module rather than a constant next to each caller, for two reasons. The
// keys have to agree -- `StateStore.bootstrap` and `StateStore.write` both
// insert `meta` id = 1, so a bootstrap that queued on its own key would still
// collide with a concurrent writer on that primary key, and the whole point of
// the lock is that they cannot. And the WAIT has to agree: three call paths took
// `pg_advisory_xact_lock` with no timeout at all, which is the defect below.
//
// WHY BOUNDED AT ALL. `pg_advisory_xact_lock` waits FOREVER. One writer stalled
// mid-transaction -- a hung WebSocket to Neon, a paused runtime, a laptop that
// slept with a request open -- and every other writer queues behind it. Each one
// is holding a pooled connection while it waits, so the queue drains the pool,
// and then reads start failing too: a single stuck write takes down the whole
// route. A bounded wait turns that into ONE request failing with a 503 and a
// `Retry-After` (db/api.ts), which the client retries from without losing the
// edit it was trying to save. Failing one request beats hanging all of them.
//
// THIS BOUNDS THE WAITERS, NOT THE HOLDER, and the difference is worth being
// precise about because the paragraph above names a case it does not close. A
// stalled holder still has the lock and still has its connection, so nothing
// here can make it let go; what changes is that the queue behind it drains
// instead of growing, so the route answers 503 rather than nothing at all.
// Turning "503 forever" into "503 until the stuck session is reaped" needs the
// HOLDER bounded, which is `idle_in_transaction_session_timeout` (and probably
// `statement_timeout`) as a connection default -- neither is set anywhere in
// this repo today, and both are disabled by default in Postgres. That is the
// obvious next move and it is deliberately not made here: it belongs with
// `openNeon`'s pool configuration, which db/pg.ts reserves for Phase 2, and it
// cannot be verified against a real Neon role from this branch.
//
// WHY `lock_timeout` RATHER THAN `pg_try_advisory_xact_lock` + A RETRY LOOP.
// Both bound the wait; they do not bound it equally well.
//   * FAIRNESS, which is the argument that actually decides it. Postgres's lock
//     manager queues waiters and wakes them in arrival order, so
//     `pg_advisory_xact_lock` is FIFO: under sustained contention every writer
//     eventually gets served. `pg_try_...` returns false immediately, so a retry
//     loop is a poll -- N writers redrawing against each other, with no queue
//     and no order. That starves whoever is unlucky while reporting success to
//     whoever is not, and the starved one still fails in the end. It also
//     dissolves the serialisation guarantee db/concurrency.test.ts was written
//     to prove, because "took the lock" stops meaning "waited its turn".
//   * ONE ROUND TRIP OF WAITING, in the server, asleep in the lock manager,
//     versus a round trip per attempt. (The retry loop does NOT have to sit
//     idle-in-transaction between attempts -- a loop that rolls back and returns
//     the client to the pool each time holds no slot. Said here because the
//     opposite was written down first, and a strawman is not a reason.)
//   * TRANSACTION-SCOPED, so it cannot leak. `set_config(..., true)` is `SET
//     LOCAL`: it reverts at COMMIT or ROLLBACK. Session-level `SET` would
//     survive the connection going back to the pool and silently apply to the
//     next borrower -- the same reason the lock itself is `_xact_` and not the
//     session-scoped variant, which is what makes both safe behind Neon's pooled
//     (PgBouncer) endpoint.
//
// WHAT IS STILL UNBOUNDED, so the next reader does not have to find out the hard
// way. `has()`, `read()` and `revision()` run in autocommit and never come
// through here, so they carry no `lock_timeout` -- an ACCESS EXCLUSIVE holder (a
// future `ALTER TABLE meta`, a `VACUUM FULL`) hangs every GET and HEAD
// indefinitely. Bounding those properly means a CONNECTION default
// (`options=-c lock_timeout=...` on the connection string) rather than a
// `set_config` in front of every read, which would double the round trips on the
// hot path; a default also sidesteps the session-`SET`-leaks-through-the-pool
// objection above, because it is what the session starts as rather than
// something a borrower mutated. Same owner as the holder timeouts: the pool.
//
// `lock_timeout` REACHING AN ADVISORY LOCK IS NOT OBVIOUS from the documentation,
// which says "a lock on a table, index, row, or other database object" without
// naming advisory locks. They are heavyweight locks (LOCKTAG_ADVISORY) taken
// through the same lock manager, so the timeout does apply -- but this repo does
// not take that on trust: db/concurrency.test.ts parks a real writer behind a
// held advisory lock against a real Postgres and asserts it comes back as
// LockUnavailableError, in bounded time. If that ever stops being true, the
// retry loop above is the fallback and the test is what will say so.
//
// TWO TIMEOUTS, NOT ONE, because the two callers differ in who can retry:
//   * a WRITE is one request with a client behind it. Fail fast, answer 503, let
//     the client come back -- a normal write is milliseconds, so three seconds of
//     waiting already means something is wrong rather than busy.
//   * STARTUP (migrations, and seeding a new database) happens once per process
//     and has nobody to retry it. The work behind the lock is the entire schema
//     plus a 15 KB seed on a possibly cold database, so a three-second bound
//     would fail a perfectly healthy cold start. It is still bounded: a wedged
//     start reports a named error instead of hanging until the platform kills it
//     with no explanation.

/**
 * The one method this module needs from a connection.
 *
 * Declared here rather than imported as `PgConnection` from db/pg.ts so this
 * module sits at the BOTTOM of the graph and imports nothing: pg.ts's migration
 * runner is a caller, and a module that states its own minimal contract cannot
 * drag a driver into anything that only wants to take a lock. `PgConnection`
 * satisfies it structurally, so callers pass their `tx` unchanged.
 *
 * NOT for `import/no-cycle`, which was the first reason written here and was
 * wrong: that rule skips type-only imports in both directions, so
 * `import type { PgConnection }` would have linted clean. The layering is the
 * reason; the lint rule never was.
 */
interface LockTaker {
  query<T>(sql: string, params?: readonly unknown[]): Promise<T[]>;
}

/**
 * The key every WRITER serialises on -- and every bootstrap, because seeding a
 * new database inserts the same `meta` row a write does. Arbitrary constants;
 * their only requirement is that everyone who touches the snapshot picks the
 * same one, and that migrations pick a different one (a migration and a write
 * are different queues).
 */
export const WRITE_LOCK = 8_723_641;
export const MIGRATION_LOCK = 8_723_642;

/** A write is a request with a client behind it: give up quickly and answer 503. */
export const WRITE_LOCK_TIMEOUT_MS = 3_000;
/** Migrating and seeding happen once per process, with nobody to retry them. */
export const STARTUP_LOCK_TIMEOUT_MS = 20_000;

/**
 * A lock this transaction waited for and did not get. Answered with 503 +
 * `Retry-After`, NOT 409 -- see db/api.ts for why that distinction is
 * load-bearing rather than cosmetic.
 *
 * `lock` IS OPTIONAL, and undefined is the honest answer rather than a gap. A
 * 55P03 raised after the advisory lock was already granted -- `writeSnapshot`
 * stalling on a table lock, say -- was not waiting on an advisory key at all,
 * and naming one would put a wrong number in the 503 body. What table it WAS
 * waiting on is in `cause`, which carries the driver's own error: the real
 * SQLSTATE and the real relation name, the two things an operator wants and the
 * two things a hand-written message throws away. Node prints it as `[cause]`.
 *
 * Plain fields rather than TypeScript parameter properties, the same as
 * StaleRevisionError and for the same reason: everything under `db/` has to run
 * under bare `node file.ts` (type stripping only, no build step), and stripping
 * cannot rewrite `constructor(readonly x: number)`. db/portability.test.ts
 * enforces it.
 */
export class LockUnavailableError extends Error {
  /** The advisory key, when an advisory key is what the wait was for. */
  readonly lock: number | undefined;
  readonly waitedMs: number;

  constructor(waitedMs: number, lock: number | undefined, cause: unknown) {
    super(
      lock === undefined
        ? `a statement was cancelled after ${waitedMs}ms waiting for a lock another ` +
            `transaction holds. Nothing was written -- retry.`
        : `gave up after ${waitedMs}ms waiting for advisory lock ${lock}; another ` +
            `transaction is holding it. The store is unchanged -- retry.`,
      { cause },
    );
    this.name = 'LockUnavailableError';
    this.lock = lock;
    this.waitedMs = waitedMs;
  }
}

/**
 * Recognise a contended-lock refusal WITHOUT `instanceof`, for exactly the
 * reason `isStaleRevisionError` in db/store.ts exists -- and this is the one
 * thing neither branch that met here could have noticed on its own.
 *
 * Next compiles server code into two module graphs, one for Server Components
 * and one for Route Handlers. This file is reached through both (app/boot-gate.tsx
 * -> server/state.ts -> db/store.ts -> here, and app/api/state/route.ts -> the
 * same chain), so there are two copies of the module and therefore two distinct
 * LockUnavailableError classes. server/state.ts pins ONE store instance to
 * globalThis, so whichever graph opened it owns the copy its `write()` throws
 * from -- and db/api.ts, running in the other graph, would have failed the
 * `instanceof` and fallen through to the 400 branch. A contended write would
 * then be reported as "your snapshot violates the schema", about data that is
 * fine, with no `Retry-After` and no way for the client to tell a stall from bad
 * input.
 *
 * The 503 branch was written on a branch that had one module graph; the
 * duplicated-graph fix was written on a branch that had no 503. Neither was
 * wrong; the combination is, and only the integration can see it.
 *
 * `name` plus the two own fields is the identity that survives a duplicated
 * module -- the same reason Node ships `util.types.isNativeError` rather than
 * telling callers to use `instanceof` across realms. `lock` is deliberately not
 * checked: `undefined` is one of its two legal values, so it distinguishes
 * nothing.
 */
export function isLockUnavailableError(e: unknown): e is LockUnavailableError {
  if (e instanceof LockUnavailableError) return true;
  return (
    typeof e === 'object' &&
    e !== null &&
    (e as { name?: unknown }).name === 'LockUnavailableError' &&
    typeof (e as { waitedMs?: unknown }).waitedMs === 'number'
  );
}

/** SQLSTATE 55P03, `lock_not_available`: what `lock_timeout` raises. */
const LOCK_NOT_AVAILABLE = '55P03';

/**
 * Both drivers surface the server's error, but only node-postgres (which
 * `@neondatabase/serverless` re-implements) is contractual about carrying
 * SQLSTATE on `.code`. The message check is the belt to that braces -- it is
 * Postgres's own wording, emitted by the server, not something either driver
 * composes.
 */
function isLockTimeout(e: unknown): boolean {
  if (typeof e !== 'object' || e === null) return false;
  if ((e as { code?: unknown }).code === LOCK_NOT_AVAILABLE) return true;
  const message = (e as { message?: unknown }).message;
  return typeof message === 'string' && message.includes('due to lock timeout');
}

/**
 * Run `fn`, and report ANY lock Postgres refused to keep waiting for as
 * LockUnavailableError rather than as a raw driver error. Pass `lock` only when
 * an advisory key is what the caller is queueing on.
 *
 * Separate from `withAdvisoryLock` because the bound outlives it. `lock_timeout`
 * is set for the TRANSACTION, so once a writer has the advisory lock and moved
 * on, the rest of its work -- `writeSnapshot`'s fourteen DELETEs and their
 * inserts -- is still under that bound. A concurrent migration's ACCESS
 * EXCLUSIVE on one of those tables would abort a DELETE with 55P03, outside any
 * advisory-lock wrapper, and db/api.ts would answer 400: "your snapshot violates
 * the schema", about data that is perfectly fine. Every 55P03 in this
 * transaction means the same thing and has to be said the same way -- nothing
 * was written, come back -- so the whole write body is wrapped, not just the
 * lock acquisition.
 *
 * IDEMPOTENT BY CONSTRUCTION. Callers nest it -- `StateStore.write` wraps a body
 * that already goes through `lockRevision` -- and an already-translated error
 * passes straight through instead of being re-wrapped with the outer caller's
 * numbers. It was previously idempotent only by ACCIDENT: LockUnavailableError's
 * message happens not to contain the substring `isLockTimeout` looks for, so an
 * edit to that sentence would silently have started double-wrapping.
 *
 * Through `isLockUnavailableError` rather than `instanceof`, so the pass-through
 * also holds for an error raised in the other module graph. Strictly a superset
 * of the old check, and free: the only case it adds is one that ought to pass
 * through and previously got re-wrapped with this caller's numbers.
 */
export async function reportingLockTimeouts<T>(
  timeoutMs: number,
  lock: number | undefined,
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (isLockUnavailableError(e)) throw e;
    if (isLockTimeout(e)) throw new LockUnavailableError(timeoutMs, lock, e);
    throw e;
  }
}

/**
 * Take `lock`, waiting at most `timeoutMs` for it, then run `fn` holding it.
 *
 * ONLY LEGAL INSIDE A TRANSACTION, and both statements say so: `pg_advisory_xact_lock`
 * releases at the end of the transaction (so outside one it locks and unlocks in
 * the same breath), and `set_config(..., true)` outside a transaction block is a
 * WARNING and a no-op. Every caller goes through `db.transact`.
 *
 * `set_config('lock_timeout', ...)` rather than `SET LOCAL lock_timeout = $1`,
 * because `SET` takes a literal and cannot take a bind parameter -- and building
 * the statement by interpolation is how a constant becomes a hole later. The
 * third argument is the `LOCAL`. Two statements rather than one: their ORDER is
 * the whole point, and Postgres does not promise left-to-right evaluation of a
 * select list, so folding them into one `SELECT set_config(...), pg_advisory_xact_lock(...)`
 * would be relying on an implementation detail to make the timeout apply at all.
 */
export function withAdvisoryLock<T>(
  tx: LockTaker,
  lock: number,
  timeoutMs: number,
  fn: () => Promise<T>,
): Promise<T> {
  return reportingLockTimeouts(timeoutMs, lock, async () => {
    await tx.query('SELECT set_config($1, $2, true)', ['lock_timeout', `${timeoutMs}ms`]);
    await tx.query('SELECT pg_advisory_xact_lock($1)', [lock]);
    return fn();
  });
}
