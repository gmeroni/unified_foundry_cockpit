// Postgres connections + the forward-only migration runner.
//
// TWO DRIVERS, ONE DIALECT. The SQL in this repo is plain Postgres, so the only
// thing that changes between them is who executes it:
//
//   * @electric-sql/pglite -- Postgres compiled to WASM, running in this
//     process. No install, no server, no network, no account. It is what
//     `npm test` and CI use and what `npm run dev` uses when DATABASE_URL is unset,
//     so the app still starts on a plane.
//   * @neondatabase/serverless -- the deployed path, over DATABASE_URL. The
//     WebSocket `Pool`, not the HTTP `neon()` helper: the write path holds a
//     lock across several round trips (lock, compare in JS, then replace), and
//     only a real session can do that.
//
// Switching between them is one environment variable and nothing else, which is
// the point -- Phase 4 exercises the Neon path by setting DATABASE_URL, with no
// code change to reach it.
//
// A PGLITE DIRECTORY IS EXCLUSIVE, and this file is what makes that true.
// PGlite does not lock its own storage directory: two openers of one
// `COCKPIT_PGDATA` became two independent databases that lost each other's
// writes, in the same process, with nothing logged. "One opener per PGlite
// directory" below owns the measurement, the lockfile and the argument for
// reclaiming a dead owner rather than refusing one.
//
// WHY POSTGRES. Vercel's filesystem is ephemeral and per-invocation, and the app
// is multi-user, which needs real locking. See data/README.md.

import {
  closeSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeSync,
} from 'node:fs';
import { hostname } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isLockUnavailableError,
  MIGRATION_LOCK,
  STARTUP_LOCK_TIMEOUT_MS,
  withAdvisoryLock,
} from './locks.ts';

export const DB_DIR = path.dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = path.join(DB_DIR, 'migrations');
export const SCHEMA_FILE = path.join(DB_DIR, 'schema.sql');
export const SEED_FILE = path.join(DB_DIR, 'seed.sql');

/**
 * The read surface db/snapshot.ts needs. Implemented by both drivers below.
 */
export interface Queryable {
  /** One parameterised statement, `$1..$n`. Returns its rows. */
  query<T>(sql: string, params?: readonly unknown[]): Promise<T[]>;
  /**
   * Several PARAMETERLESS statements, in one round trip where the driver can do
   * that, returning one row array per statement in order. Assembling a snapshot
   * is 15 `SELECT`s; over a network that is the difference between 15 latencies
   * and one. They also arrive as ONE implicit transaction, so a snapshot cannot
   * straddle a concurrent write the way 15 separate pooled queries could.
   */
  batch(statements: readonly string[]): Promise<unknown[][]>;
}

/** A Postgres connection: `Queryable` plus the whole-file execution a writer needs. */
export interface PgConnection extends Queryable {
  /** Run a multi-statement script (a migration, the seed). No parameters, no results. */
  script(sql: string): Promise<void>;
}

export interface PgDatabase extends PgConnection {
  /**
   * Run `fn` inside one transaction, rolling back on any throw.
   *
   * Everything `fn` does must go through the connection it is handed, not the
   * database: on the pooled driver they are different sessions, and a statement
   * sent to the wrong one is outside the transaction.
   */
  transact<T>(fn: (tx: PgConnection) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface OpenOptions {
  /**
   * Postgres connection string. Present => Neon (or any Postgres). Absent =>
   * the embedded PGlite database, so tests and offline dev need no service.
   */
  databaseUrl?: string;
  /**
   * PGlite storage directory. Absent => in memory, which is what tests want.
   * Ignored when `databaseUrl` is set.
   *
   * EXCLUSIVE while it is open. A second opener gets DataDirLockedError rather
   * than a second database -- "One opener per PGlite directory" below is why
   * that has to be enforced here instead of asked for in a README.
   */
  dataDir?: string;
}

// ---------------------------------------------------------------------------
// Migrations
// ---------------------------------------------------------------------------

/** `0001_initial_schema.sql` -> `0001_initial_schema`, sorted by filename. */
export function migrationFiles(dir: string = MIGRATIONS_DIR): Array<{ id: string; file: string }> {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((f) => ({ id: f.replace(/\.sql$/, ''), file: path.join(dir, f) }));
}

/**
 * Apply every migration the database has not seen yet, each inside its own
 * transaction, recording it in `schema_migrations`. Forward-only by design:
 * there is no down-migration, because a Neon branch is a snapshot you can fork.
 * Returns the ids actually applied (empty when already current).
 *
 * Postgres runs DDL transactionally, so a migration that fails halfway leaves
 * no half-created tables behind.
 *
 * LOCKED, because on a serverless deployment "one process starts up" becomes
 * "several invocations start up at once against a database that has never been
 * migrated". Two of those racing would both pass `CREATE TABLE IF NOT EXISTS`
 * (which is not atomic against a concurrent create: one gets a duplicate-key
 * error on pg_type) and both try to apply 0001. The lock is a number rather than
 * a row, so it exists before the bookkeeping table does, and it is
 * transaction-scoped so it survives a pooler and cannot leak.
 *
 * The wait for it is BOUNDED (STARTUP_LOCK_TIMEOUT_MS) rather than forever, and
 * generously so: what sits behind this lock is the whole schema on a database
 * that may be cold. A bound long enough not to fail a healthy cold start, short
 * enough that a wedged one says LockUnavailableError instead of hanging until
 * the platform kills it without a reason. db/locks.ts argues the numbers.
 */
export async function applyMigrations(
  db: PgDatabase,
  dir: string = MIGRATIONS_DIR,
): Promise<string[]> {
  await db.transact((tx) =>
    withAdvisoryLock(tx, MIGRATION_LOCK, STARTUP_LOCK_TIMEOUT_MS, () =>
      tx.script(
        'CREATE TABLE IF NOT EXISTS schema_migrations (id text PRIMARY KEY, applied_at text NOT NULL)',
      ),
    ),
  );

  const applied: string[] = [];
  for (const { id, file } of migrationFiles(dir)) {
    const sql = readFileSync(file, 'utf8');
    let didApply: boolean;
    try {
      didApply = await db.transact((tx) =>
        withAdvisoryLock(tx, MIGRATION_LOCK, STARTUP_LOCK_TIMEOUT_MS, async () => {
          // Re-read INSIDE the lock rather than from a list taken before it:
          // another process may have applied this one while we were waiting.
          const done = await tx.query('SELECT id FROM schema_migrations WHERE id = $1', [id]);
          if (done.length > 0) return false;
          await tx.script(sql);
          await tx.query('INSERT INTO schema_migrations (id, applied_at) VALUES ($1, $2)', [
            id,
            new Date().toISOString(),
          ]);
          return true;
        }),
      );
    } catch (e) {
      // A lock we never got is not a broken migration, and flattening it into
      // this message would lose that: the caller can retry a contended start and
      // must not retry bad SQL. Keep the named error.
      //
      // Through the guard rather than `instanceof`, which here is uniformity
      // rather than necessity: the throw is in the copy of db/locks.ts THIS
      // module imported, so the two cannot be different classes today. The rule
      // "never `instanceof` these two error types" is worth being able to grep
      // for and audit in one pass -- db/locks.ts explains what Next's duplicated
      // module graphs do to the alternative -- and the day this call moves
      // behind another layer the guard is already right.
      if (isLockUnavailableError(e)) throw e;
      throw new Error(`migration ${id} failed: ${e instanceof Error ? e.message : String(e)}`, {
        cause: e,
      });
    }
    if (didApply) applied.push(id);
  }
  return applied;
}

/**
 * Refuse a server that will not hand back the doubles it was given.
 *
 * `double precision` crosses the wire as TEXT in both drivers, so an exact round
 * trip depends on the server rendering the shortest representation that parses
 * back to the same bits -- which it does only when `extra_float_digits >= 1`.
 * Postgres 12 and later default to 1, but the setting is per-role and per-
 * database, so one `ALTER ROLE app SET extra_float_digits = 0` on a Neon branch
 * would silently re-round every euro in the store. Demonstrated, not feared:
 * at 0, a stored 833.0000000000001 reads back as 833.
 *
 * Nothing else in this repo would notice, including the fidelity check, because
 * both sides of its comparison read from the same server. So it is asserted
 * once, at open, where it is a startup error rather than a slow-moving lie.
 */
async function assertExactFloatOutput(db: PgDatabase): Promise<void> {
  const [row] = await db.query<{ extra_float_digits: string }>('SHOW extra_float_digits');
  const digits = Number(row?.extra_float_digits);
  if (!(digits >= 1)) {
    throw new Error(
      `this Postgres has extra_float_digits = ${row?.extra_float_digits ?? 'unknown'}; ` +
        `it must be >= 1 or stored doubles are re-rounded on the way out ` +
        `(833.0000000000001 reads back as 833). Fix the role or database default.`,
    );
  }
}

/**
 * Refuse a server whose transactions would not see a concurrent commit.
 *
 * THREE PLACES IN THIS LAYER TAKE A LOCK AND THEN RE-READ UNDER IT, and all
 * three are correct only under READ COMMITTED, where each statement takes a
 * fresh snapshot: `applyMigrations` re-reading `schema_migrations`,
 * `StateStore.bootstrap` re-reading `hasSnapshot`, and `lockRevision` re-reading
 * `meta`. Under REPEATABLE READ the transaction's snapshot is fixed at its FIRST
 * statement -- which is `SELECT set_config(...)`, before the lock is even
 * requested -- so the re-read would look straight past the winner's committed
 * row and every one of those double-checks would quietly stop working. Bootstrap
 * would collide on `meta`'s primary key again; a writer would read revision 0
 * and overwrite a newer snapshot.
 *
 * READ COMMITTED is Postgres's default, so nothing has to be set. But
 * `default_transaction_isolation` is settable per role and per database -- one
 * `ALTER ROLE app SET default_transaction_isolation = 'repeatable read'` on a
 * Neon branch would re-break all three, silently, with every test still green
 * (PGlite would keep the default, and CI runs there for everything but
 * db/concurrency.test.ts). So it is asserted once, at open, where a bad value is
 * a startup error rather than a lost write. Exactly the reasoning, and exactly
 * the shape, of the float check above.
 */
async function assertReadCommitted(db: PgDatabase): Promise<void> {
  const [row] = await db.query<{ default_transaction_isolation: string }>(
    'SHOW default_transaction_isolation',
  );
  const level = row?.default_transaction_isolation;
  if (level !== 'read committed') {
    throw new Error(
      `this Postgres defaults transactions to '${level ?? 'unknown'}'; this store ` +
        `needs 'read committed', because every lock it takes is followed by a ` +
        `re-read that a fixed transaction snapshot would look straight past ` +
        `(see db/locks.ts). Fix the role or database default.`,
    );
  }
}

// ---------------------------------------------------------------------------
// One opener per PGlite directory
// ---------------------------------------------------------------------------
//
// PGlite DOES NOT LOCK ITS OWN DIRECTORY, and data/README.md said for two phases
// that it did. Measured on @electric-sql/pglite 0.5.8, Node 24, Windows:
//
//   * TWO OPENS IN ONE PROCESS both succeed and become TWO INDEPENDENT
//     DATABASES. Both run db/seed.sql. Neither sees the other's writes -- a
//     `write()` through the first returns a new revision while the second still
//     reads the old one -- and reopening the directory after both close does not
//     find the committed write at all. On the measurement that opened this
//     branch the reopen did not merely lose it: PGlite aborted the WASM runtime
//     (`RuntimeError: Aborted()`). No error at any earlier point.
//   * TWO OPENS IN TWO PROCESSES race the same files and one dies inside
//     `applyMigrations` with `unexpected data beyond EOF in block N of relation
//     "base/5/1249"`. Corruption, not a refusal.
//
// The first is the worse one, and it is the reason this section exists rather
// than another paragraph of advice. A write that returned a new revision and
// then was not there is the exact failure this whole migration was started to
// remove, and app/boot-gate.tsx already states the principle it breaks: an
// editor that silently forks is more dangerous than one that refuses to open.
//
// SO THE DIRECTORY GETS A REAL LOCK, taken before PGlite touches the files and
// released by `close()`. `fs.openSync(file, 'wx')` is the whole mechanism: an
// atomic create-or-fail, which is the one mutual-exclusion primitive Node
// exposes on a plain filesystem. There is no `flock` in `node:fs`.
//
// WHAT THIS CLOSES COMPLETELY, and it is the part that matters:
//   * two opens in ONE process. `openSync` is synchronous, so the loser cannot
//     interleave inside the winner's create-write-close, and it then reads a
//     pid that is its own. Deterministic, and db/store.test.ts reproduces it.
//   * two opens in two processes where THE FIRST IS STILL RUNNING -- the second
//     server, a script pointed at a directory a dev server holds. This
//     is the case that actually happens, and the create is atomic against it.
//
// WHAT IT DOES NOT CLOSE, stated here rather than left to be discovered. Two
// processes that start within the same instant, against a directory whose owner
// DIED, can both conclude the lock is stale and both reclaim it. Reclaiming is a
// read-then-unlink-then-create, and there is no atomic "replace only if still
// stale" in `node:fs` -- closing that window needs a second lock guarding the
// first, whose own staleness then needs a third. The window is the microseconds
// between one reclaimer's read and another's unlink, it needs a crashed owner to
// open at all, and what it degrades to is the behaviour of every version before
// this one. Against that: the status quo has no window, because it always
// forks. A second lock is the obvious next move and is deliberately not made,
// for the reason db/locks.ts declines to bound a stalled lock HOLDER -- it wants
// a measured failure first, and there is not one.
//
// STALE LOCKS ARE RECLAIMED RATHER THAN REFUSED, which is the one place this
// design accepts a window instead of a wall, so here is the argument. `exit`
// handlers DO NOT RUN when a process is stopped by a signal -- measured, both
// SIGINT and SIGTERM -- and nothing in this repo closes the store on the server
// path anyway (server/state.ts pins it to globalThis and never lets go). So
// Ctrl-C on `COCKPIT_PGDATA=data/pgdata npm run dev`, which is HOW A DEV SERVER
// IS STOPPED, always leaves the lockfile behind. A guard that refuses every
// second `npm run dev` is a guard that gets deleted from the repo within a week,
// and then the silent fork is back with nothing watching for it. Reclaiming a
// provably-dead owner keeps the guard where the developer will tolerate it.
//
// A FALSE "DEAD" IS THE ONLY DANGEROUS MISREAD, and pid reuse is not it. A
// recycled pid makes a dead owner look ALIVE, so it refuses when it could have
// opened -- annoying, and the message says which file to remove. A false "dead"
// needs the pid to belong to a DIFFERENT PID NAMESPACE, which is exactly what a
// network share, a synced folder or a bind mount gives you: pid 4242 on the
// machine holding the lock has nothing to do with pid 4242 here, and this repo's
// own advice (`COCKPIT_PGDATA=data/pgdata`) puts the directory inside a
// OneDrive-synced tree. That case corrupts the store the way two processes
// already do. So the record carries the hostname AND the platform, and a foreign
// pair is refused without probing at all -- a pid is evidence only where it was
// issued. `process.kill` is read the same way round: everything that is not
// ESRCH means alive, so an outcome nobody anticipated refuses.
//
// NARROWED, NOT CLOSED, and this is the sentence to read sceptically because it
// is the one carrying the whole case for reclaiming rather than refusing. Two
// fields are a heuristic for a pid namespace, not an identity. WSL2 defaults its
// hostname to the WINDOWS machine name, which is why `platform` is in there at
// all; two containers from one image with a fixed `--hostname` on a shared
// volume match on both and are still separate namespaces. What is left is:
// reclaiming from a live owner in another namespace that agrees with this one on
// hostname and platform. If you are pointing COCKPIT_PGDATA at shared storage,
// that is the risk, and the answer is not to -- "Which Postgres" in
// data/README.md means a directory on the machine running the server.

/**
 * The lockfile, INSIDE the directory it locks.
 *
 * Inside rather than beside, for three reasons. Two paths to one directory (a
 * symlink, `data/pgdata` against its resolved absolute form) are one lockfile
 * with no path canonicalisation on our side, which is one class of bug that
 * cannot happen. It is deleted, moved and copied WITH the store, so `rm -rf` on
 * a directory cannot leave a lock behind naming something that no longer exists.
 * And it needs write permission nowhere the caller has not already asked us to
 * write a database.
 *
 * A PGDATA tolerates the stranger: Postgres does not enumerate its own top level
 * looking for files it did not create, and PGlite 0.5.8 was measured accepting a
 * directory holding this file before `initdb`, after `initdb`, and on reopen.
 *
 * Exported for db/store.test.ts, which has to plant one naming a dead process.
 */
export const DATA_DIR_LOCK_FILE = '.ufrm-lock';

/** What the lockfile says. Read defensively -- a human may have edited it. */
interface DataDirLockRecord {
  pid: number;
  /**
   * `os.hostname()`. NOT for display -- see `DataDirLockedError`, which says
   * "a different machine" and never repeats this value. It is here so the pid
   * above can be known to be meaningless rather than assumed meaningful.
   */
  host: string;
  /**
   * `process.platform`, and it is here because the hostname ALONE is not a pid
   * namespace. WSL2 takes the Windows machine name as its default hostname, so a
   * dev server inside WSL holding `/mnt/c/.../data/pgdata` and an opener on the
   * Windows side agree on `host` and share nothing else -- the WSL owner's live
   * pid, probed from Windows, is a pid nobody has, which is the false "dead"
   * that reclaims a directory somebody is writing to. `win32` against `linux`
   * separates that pair for the cost of one field. (Documented WSL behaviour;
   * NOT measured here, because this machine has no WSL installed.)
   *
   * It does not close the general case and the header says so: two containers
   * from one image with a fixed `--hostname` on a shared volume match on both
   * fields. Narrower, not closed.
   */
  platform: string;
  takenAt: string;
}

/** Who holds the lock, as far as this machine can prove. */
type LockHolder =
  /** This very process. Reclaiming would be reclaiming from ourselves. */
  | { kind: 'self'; pid: number }
  /** A live process here. The common case, and the one the lock is for. */
  | { kind: 'live'; pid: number }
  /** A process here that is gone. The only holder that is reclaimed. */
  | { kind: 'dead'; pid: number }
  /** Another machine's pid. Unknowable from here, so never reclaimed. */
  | { kind: 'elsewhere' }
  /** No record we can read. Unknowable, so never reclaimed. */
  | { kind: 'unreadable'; why: string }
  /** Someone took it in the instant we were looking. Retrying is the answer. */
  | { kind: 'contended' };

/**
 * Is `pid` a process on this machine?
 *
 * Signal 0 performs the permission and existence check and delivers nothing.
 * ONLY ESRCH IS EVIDENCE OF ABSENCE, and the test is written that way round on
 * purpose: every other outcome answers "alive", so an answer nobody anticipated
 * refuses rather than reclaims.
 *
 * That is not defensive padding, it is a bug this had. `code === 'EPERM'` reads
 * identically until you find a third code, and there is one: a pid past int32
 * (`3000000000`) makes `process.kill` throw ERR_INVALID_ARG_TYPE -- a TypeError,
 * not an errno -- and the old test called that dead and took the lock over.
 * Measured, and the `!= 'ESRCH'` form cannot go wrong the same way again.
 *
 * EPERM is the answer that matters most and the one this must not get wrong: a
 * process that EXISTS and that we may not signal -- another user, a higher
 * integrity level -- and on Windows that is the routine answer rather than the
 * exotic one (`process.kill(4, 0)`, the System process, gives EPERM here).
 *
 * The caller has already rejected a non-positive pid, and must: on POSIX
 * `process.kill(0, 0)` addresses the whole process GROUP and a negative pid
 * addresses another one, so an unvalidated number out of a file someone could
 * have edited is not a thing to hand to `kill`.
 */
function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as { code?: unknown }).code !== 'ESRCH';
  }
}

/** Read the lockfile and say what can be PROVEN about its owner. */
function lockHolder(lockFile: string): LockHolder {
  let raw: string;
  try {
    raw = readFileSync(lockFile, 'utf8');
  } catch (e) {
    // Gone between the create that failed and this read, so the owner released
    // it in that instant and the directory is free. Reported as contention
    // rather than opened, because opening from here would mean a second claim
    // path with a second set of races in it; "start again" costs one command
    // and this cannot happen twice in a row unless something else is churning
    // the lock, which is itself the thing worth reporting.
    return (e as { code?: unknown }).code === 'ENOENT'
      ? { kind: 'contended' }
      : { kind: 'unreadable', why: `it could not be read (${(e as Error).message})` };
  }
  let record: Partial<DataDirLockRecord>;
  try {
    record = JSON.parse(raw) as Partial<DataDirLockRecord>;
  } catch {
    // Also the torn-write case -- the file exists and is empty because its owner
    // is between `openSync` and `writeSync`. Which is a HELD lock, and refusing
    // is right. (It cannot happen within one process: the create, the write and
    // the close below are one synchronous run with no await to yield at.)
    return { kind: 'unreadable', why: 'it does not hold a lock record' };
  }
  const { pid, host, platform } = record;
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) {
    return { kind: 'unreadable', why: 'it names no process' };
  }
  // Before the liveness probe, never after: in another pid namespace the probe
  // does not return a wrong answer so much as an unrelated one. Both fields,
  // because `host` alone matches across the WSL boundary -- see the record.
  if (host !== hostname() || platform !== process.platform) return { kind: 'elsewhere' };
  if (pid === process.pid) return { kind: 'self', pid };
  return isProcessAlive(pid) ? { kind: 'live', pid } : { kind: 'dead', pid };
}

/** The one instruction that clears a lock nothing is using. */
const removeIt = (lockFile: string): string => `remove it and start again: rm "${lockFile}"`;

/**
 * A PGlite directory that is already open. Raised by `connect()`, so
 * `StateStore.open` never reaches bootstrap and the server does not start.
 *
 * NAMES THE DIRECTORY, and that is a deliberate exception to how db/store.ts's
 * EMPTY_STORE_REMEDY is built rather than an oversight. That constant
 * interpolates nothing because server/state.ts RENDERS it into a page body, and
 * a driver's message names the endpoint or the role it could not reach. A local
 * directory path is not a credential -- and this error is unreachable on a
 * deployment, which has a `DATABASE_URL` and never opens a directory at all.
 * Nothing renders this one: server/state.ts's default branch logs it to the
 * server and gives the page a bare reference, which for a failure that only
 * happens on a developer's own machine puts the message exactly where that
 * developer already is. Widening the render rule to interpolated strings, to
 * save one glance at a terminal, would be the wrong trade.
 *
 * NO `isDataDirLockedError` GUARD, unlike the three other named errors in this
 * layer, and the omission is the point: each of those exists because something
 * BRANCHES on the error across Next's two module graphs and got the branch
 * wrong. Nothing branches on this one -- it has to be read, not handled -- so a
 * fourth guard would be a pattern followed rather than a bug prevented. The day
 * a caller needs to distinguish it, the guard goes in for their reasons.
 *
 * Plain fields rather than TypeScript parameter properties, the same as
 * StaleRevisionError, LockUnavailableError and EmptyStoreError: everything under
 * `db/` has to run under bare `node file.ts` (type stripping only, no build
 * step), and stripping cannot rewrite `constructor(readonly x: string)`.
 * db/portability.test.ts enforces it.
 */
export class DataDirLockedError extends Error {
  readonly dataDir: string;
  readonly lockFile: string;

  constructor(dataDir: string, lockFile: string, holder: LockHolder) {
    super(`${dataDir} is not available: ${DataDirLockedError.explain(lockFile, holder)}`);
    this.name = 'DataDirLockedError';
    this.dataDir = dataDir;
    this.lockFile = lockFile;
  }

  /**
   * One sentence about the owner, then one instruction. Kept together so the
   * five of them can be read against each other -- they differ in exactly one
   * thing, which is what the reader should do next, and that is the whole value
   * of a named error over a stack trace.
   */
  private static explain(lockFile: string, holder: LockHolder): string {
    switch (holder.kind) {
      case 'self':
        return (
          `this process already has it open. Close the first store before ` +
          `opening a second -- two opens of one PGlite directory are two ` +
          `independent databases, and the first one's committed writes are lost. ` +
          `Do NOT remove ${lockFile} while that store is open; it is using it. ` +
          // The one way this arrives with no store behind it: a `close()` whose
          // `pg.close()` rejected keeps the lock deliberately (see `openPglite`),
          // and server/state.ts then retries the open on every request and gets
          // this message for ever. Saying so is the difference between a
          // dead end and a restart.
          `If the store that took it has already failed to close, only restarting ` +
          `this process releases it.`
        );
      case 'live':
        return (
          `pid ${holder.pid} has it open. Run one server per COCKPIT_PGDATA: a ` +
          `second opener does not queue, it forks the database and loses writes. ` +
          `Stop that process, or point COCKPIT_PGDATA somewhere else.`
        );
      case 'dead':
        // Not thrown today -- a dead owner is reclaimed. Written because the
        // `switch` is exhaustive by design (a new LockHolder must not compile
        // until it has a sentence), and because refusing here is one edit away
        // if the reclaim window above ever turns out to matter.
        return (
          `the process that had it open is gone, but the lock is still here. ` +
          `Nothing is using the directory, so ${removeIt(lockFile)}`
        );
      case 'elsewhere':
        return (
          `a process on a different machine has it open, and nothing here can ` +
          `tell whether that process is still running -- this directory is on ` +
          `shared storage (a network share, a synced folder, a bind mount). Keep ` +
          `COCKPIT_PGDATA on the machine running the server. If you are certain ` +
          `nothing is using it, ${removeIt(lockFile)}`
        );
      case 'unreadable':
        return (
          `${lockFile} says it is locked but not by whom -- ${holder.why}. That ` +
          `proves nothing about the owner, so this refuses rather than guesses. ` +
          `If no server is using this directory, ${removeIt(lockFile)}`
        );
      case 'contended':
        // TWO PRODUCERS, one sentence, and the sentence has to cover both or it
        // describes the wrong event half the time. The lock was RELEASED in the
        // instant between the failed create and the read (so the next attempt
        // just succeeds), or another opener claimed it in that instant (so the
        // next attempt says who by pid). Either way nothing was opened here and
        // the action is the same.
        return (
          `it was released or claimed by someone else in the instant between ` +
          `finding it and reading it, so nothing was opened here. Start again -- ` +
          `the next attempt sees a settled directory and will say what it found.`
        );
    }
  }
}

/** `openSync(..., 'wx')`: create, or fail because it is there. Nothing between. */
function claimLockFile(lockFile: string): boolean {
  let fd: number;
  try {
    fd = openSync(lockFile, 'wx');
  } catch (e) {
    if ((e as { code?: unknown }).code === 'EEXIST') return false;
    throw e;
  }
  // Written and closed with no `await` anywhere, so no second opener in this
  // process can observe the file between its creation and its contents. A
  // second PROCESS can, and `lockHolder` refuses an empty file for that reason.
  try {
    const record: DataDirLockRecord = {
      pid: process.pid,
      host: hostname(),
      platform: process.platform,
      takenAt: new Date().toISOString(),
    };
    // A SHORT WRITE FAILS SAFE and is therefore not looped over: a truncated
    // record does not parse, so the next opener reads `unreadable` and refuses.
    // A write that THROWS does not, which is what the catch below is for.
    writeSync(fd, `${JSON.stringify(record)}\n`);
  } catch (e) {
    // An empty lockfile refuses every future opener, for ever, because nothing
    // can be proven about it -- so a claim that fails halfway must not leave one
    // behind. ENOSPC at exactly this moment would otherwise brick the directory
    // in precisely the way the reclaim design refuses to allow.
    closeSync(fd);
    rmSync(lockFile, { force: true });
    throw e;
  }
  closeSync(fd);
  return true;
}

/**
 * Take the directory, or throw DataDirLockedError. Returns the release, which is
 * idempotent and is what `close()` calls.
 *
 * `mkdirSync` first because the lockfile has to go INSIDE a directory that may
 * not exist yet, and taking the lock before `PGlite.create` is the entire point
 * -- the cross-process corruption above surfaced inside `applyMigrations`, long
 * after both openers had already begun writing files.
 */
function acquireDataDirLock(dataDir: string): () => void {
  const lockFile = path.join(dataDir, DATA_DIR_LOCK_FILE);
  mkdirSync(dataDir, { recursive: true });

  if (!claimLockFile(lockFile)) {
    const holder = lockHolder(lockFile);
    if (holder.kind !== 'dead') throw new DataDirLockedError(dataDir, lockFile, holder);
    rmSync(lockFile, { force: true });
    // Once, and never in a loop. Losing this create means another opener
    // reclaimed the same stale lock in the same instant -- the window this
    // section documents -- and the honest answer is to report contention rather
    // than to keep unlinking whatever is there until we win, which is how a
    // reclaim turns into a way to steal a LIVE lock.
    if (!claimLockFile(lockFile)) {
      throw new DataDirLockedError(dataDir, lockFile, { kind: 'contended' });
    }
    // AFTER the claim, not before it: printed on the way past a `throw`, this
    // line would report a takeover that did not happen. One line, and neutrally
    // worded, because after every Ctrl-C this is the NORMAL path and a warning
    // nobody can act on is a warning people learn to skip. It is still worth
    // printing -- if you did not stop a server, this is how you find out one
    // died.
    //
    // `console.warn` AND NOT `StoreOptions.log`, which is where every other
    // store-lifecycle message goes and is why db/pg.test.ts has to spy on the
    // console. There is no logger at this layer to inject: the lock is taken
    // inside the driver, below the store that owns that option, and threading one
    // down for a single line would put a store concern into `openPglite`.
    // `openNeon`'s idle-client handler below writes straight to the console for
    // the same reason.
    console.warn(
      `[state] took over ${lockFile} from pid ${holder.pid}, which is no longer running`,
    );
  }

  let released = false;
  return () => {
    // Idempotent, and not merely for tidiness: a second release would unlink
    // whatever is at that path, which after the first release may be a lock a
    // DIFFERENT process now holds. That would silently re-open the hazard this
    // whole section exists to close, from the code that closes it.
    if (released) return;
    released = true;
    // AND THE SAME ARGUMENT APPLIES TO THE FIRST RELEASE, which is what the
    // idempotence flag alone missed. The file at this path may not be the one we
    // created: someone follows the `rm "<lockFile>"` three of the messages above
    // print while this store is open, or the reclaim race this section documents
    // ran and both openers claimed. Then `rmSync` here deletes a LIVE owner's
    // lock, and the resulting state is worse than the unlocked directory this
    // branch started from -- held, but advertising itself as free, with every
    // opener downstream believing the advertisement.
    //
    // Checked rather than assumed, and not atomic either: `readFileSync` then
    // `rmSync` has its own window. What it buys is the size of that window --
    // microseconds instead of the whole lifetime of the store -- and a failure
    // direction, because the unchecked version deletes a stranger's lock while
    // this one leaves it alone.
    const holder = lockHolder(lockFile);
    if (holder.kind !== 'self') {
      // Not silent. Reaching here means the lock we took was taken from us, and
      // whoever holds the directory now does not know they are sharing it.
      console.warn(
        `[state] ${lockFile} is no longer this process's lock, so it was left alone. ` +
          `Something removed it while the store was open -- do not remove a lockfile ` +
          `a running server is holding.`,
      );
      return;
    }
    rmSync(lockFile, { force: true });
  };
}

/**
 * Refuse a server that would not render a `date` as 'YYYY-MM-DD'.
 *
 * `sow.start_date` and `sow.end_date` (db/migrations/0006_sow_owner_term.sql)
 * reach the app as the TEXT Postgres sends, untouched -- see `keepDateText` --
 * and that text is ISO only while DateStyle's output half is ISO. It is the
 * default, and it is per role and per database like the two settings above, so
 * one `ALTER ROLE app SET DateStyle = 'SQL, DMY'` would hand every WO term to
 * the wire gate as '15/01/2026', which it refuses, and every save would 400.
 * Asserted at open for the same reason and in the same shape as those two.
 */
async function assertIsoDateOutput(db: PgDatabase): Promise<void> {
  const [row] = await db.query<{ DateStyle?: string; datestyle?: string }>('SHOW DateStyle');
  const style = row?.DateStyle ?? row?.datestyle;
  if (!(typeof style === 'string' && style.toUpperCase().startsWith('ISO'))) {
    throw new Error(
      `this Postgres renders dates as '${style ?? 'unknown'}'; this store needs DateStyle ` +
        `'ISO, ...', because a Work Order's term is read back as the text Postgres sends ` +
        `and must be 'YYYY-MM-DD'. Fix the role or database default.`,
    );
  }
  // THE DRIVER HALF OF THE SAME CLAIM, MEASURED AT OPEN. The override that keeps
  // OID 1082 as text is configured per driver (PGlite `parsers`, Neon `types`),
  // and the Neon half has only ever been exercised by a library's type
  // signature. If a driver ignored it, a Work Order's dates would arrive as Date
  // objects, serialize as timestamps, and fail db/wire.ts's isIsoDate on the
  // next save -- a 400 on every write, after migration 0006 has already run. A
  // store that cannot read a date back as text refuses to start instead.
  const [probe] = await db.query<{ d: unknown }>("SELECT DATE '2026-01-31' AS d");
  assertDateText(probe?.d, 'a single query');
  // AND THROUGH `batch`, WITH THE DATE IN A LATER STATEMENT, because that is the
  // path that broke while the probe above passed. node-postgres builds a fresh
  // result for each statement of a multi-statement query, and a POOL-level
  // `types` reached only the first one, so `assembleSnapshot` -- one batch, `sow`
  // thirteenth -- read every Work Order date as a Date. The server then handed
  // every client a snapshot its own write gate refused (2026-11-25: every save
  // answered 400 once a Work Order had a term). `neonConnection` now passes the
  // override on each query; this keeps it from regressing silently.
  const [, [batched]] = (await db.batch(['SELECT 1 AS one', "SELECT DATE '2026-01-31' AS d"])) as [
    unknown[],
    Array<{ d: unknown }>,
  ];
  assertDateText(batched?.d, 'the second statement of a batch');
}

function assertDateText(value: unknown, where: string): void {
  if (value === '2026-01-31') return;
  throw new Error(
    `this driver returned a date as ${value instanceof Date ? 'a Date object' : String(value)} ` +
      `in ${where}, not the text '2026-01-31'; the OID 1082 parser override in db/pg.ts did ` +
      `not apply, and a Work Order's term would not survive a round trip.`,
  );
}

// ---------------------------------------------------------------------------
// `date` columns arrive as text, in both drivers
// ---------------------------------------------------------------------------

/** Postgres's OID for `date`. Fixed by the catalogue (pg_type), not configurable. */
const DATE_OID = 1082;

/**
 * The parser installed for `date` in both drivers: none at all.
 *
 * BOTH DEFAULTS ARE WRONG, AND WRONG DIFFERENTLY. Measured on this repo's
 * versions: PGlite parses '2026-01-15' into a Date at UTC midnight, and
 * @neondatabase/serverless (node-postgres's pg-types) into a Date at LOCAL
 * midnight -- so under CET the deployed driver's value is 2026-01-14T23:00Z and
 * the test driver's is not. A calendar date has no time zone, and the only
 * representation that cannot acquire one is the text Postgres already sent.
 * db/rows.generated.ts types `date` as `string` on the strength of this.
 */
const keepDateText = (value: string): string => value;

// ---------------------------------------------------------------------------
// Driver: PGlite (tests, CI, offline dev)
// ---------------------------------------------------------------------------

/**
 * The slice of PGlite this module uses, declared rather than imported: pglite is
 * a devDependency (the deployed app talks to Neon), and a type-only import of a
 * package that may not be installed is still a compile error.
 */
interface PgliteResults {
  rows: unknown[];
}
interface PgliteConnection {
  query(sql: string, params?: readonly unknown[]): Promise<PgliteResults>;
  exec(sql: string): Promise<PgliteResults[]>;
}
interface PgliteInstance extends PgliteConnection {
  transaction<T>(fn: (tx: PgliteConnection) => Promise<T>): Promise<T | undefined>;
  close(): Promise<void>;
}

function pgliteConnection(pg: PgliteConnection): PgConnection {
  return {
    async query<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
      const result = await pg.query(sql, params);
      return result.rows as T[];
    },
    async batch(statements: readonly string[]): Promise<unknown[][]> {
      if (statements.length === 0) return [];
      const results = await pg.exec(statements.join(';\n'));
      if (results.length !== statements.length) {
        throw new Error(
          `batch: sent ${statements.length} statements, got ${results.length} results`,
        );
      }
      return results.map((r) => r.rows);
    },
    async script(sql: string): Promise<void> {
      await pg.exec(sql);
    },
  };
}

async function openPglite(dataDir?: string): Promise<PgDatabase> {
  const { PGlite } = (await import('@electric-sql/pglite')) as unknown as {
    PGlite: {
      create(
        dataDir?: string,
        options?: { parsers: Record<number, (value: string) => unknown> },
      ): Promise<PgliteInstance>;
    };
  };
  // NO DIRECTORY, NO LOCK, and that is the path almost everything takes. An
  // in-memory PGlite database IS its instance: it cannot be shared, so there is
  // nothing to exclude and nothing to refuse. `npm test`, `npm run gen:check`
  // and the e2e server all run here -- playwright.config.ts blanks
  // COCKPIT_PGDATA to `''` for exactly that reason -- so none of them pays for
  // the lock or can be turned red by it.
  //
  // Truthiness rather than `!== undefined`, to agree with server/state.ts's
  // `process.env.COCKPIT_PGDATA || undefined`: a blanked variable means "in
  // memory" everywhere, and a `dataDir: ''` reaching here must not create a
  // lockfile in the working directory.
  const releaseLock = dataDir ? acquireDataDirLock(dataDir) : (): void => {};
  let pg: PgliteInstance;
  try {
    pg = await PGlite.create(dataDir, { parsers: { [DATE_OID]: keepDateText } });
  } catch (e) {
    // The one place the lock has to be handed back by hand: there is no
    // instance, so there is no `close()` for the caller to reach. `openDb`
    // closes on a failed assertion or migration, and that path releases it.
    releaseLock();
    throw e;
  }
  const connection = pgliteConnection(pg);
  return {
    ...connection,
    // PGlite's own transaction() rather than a hand-rolled BEGIN/COMMIT: it
    // holds the instance's query queue for the duration, so two overlapping
    // writes cannot interleave their statements in the single connection PGlite
    // has. The callback's return value comes back through it unchanged.
    transact<T>(fn: (tx: PgConnection) => Promise<T>): Promise<T> {
      return pg.transaction(async (tx) => fn(pgliteConnection(tx))) as Promise<T>;
    },
    // AFTER the instance has shut down, and NOT in a `finally`. A `pg.close()`
    // that rejects leaves an instance whose state is unknown and whose files may
    // still be open, and releasing the directory at that moment would hand it to
    // a second opener -- which is the corruption at the top of this file, caused
    // by the code written to prevent it. So a failed close deliberately keeps
    // the lock: the refusal that follows names a pid that really is alive and
    // really is holding the directory, which is the truth.
    async close(): Promise<void> {
      await pg.close();
      releaseLock();
    },
  };
}

// ---------------------------------------------------------------------------
// Driver: Neon (deployed, and local dev against a Neon branch)
// ---------------------------------------------------------------------------

/** The slice of node-postgres's API that `@neondatabase/serverless` re-implements. */
interface PgResult {
  rows: unknown[];
}
/** node-postgres's query config: the text, its parameters, and the parsers for EVERY result. */
interface PgQueryConfig {
  text: string;
  values?: unknown[];
  types: PgTypeOverrides;
}
interface PgClient {
  query(config: PgQueryConfig): Promise<PgResult | PgResult[]>;
  /** Pass an error to DESTROY the client instead of returning it to the pool. */
  release(destroyBecause?: Error): void;
}
interface PgPool {
  connect(): Promise<PgClient>;
  query(config: PgQueryConfig): Promise<PgResult | PgResult[]>;
  on(event: 'error', listener: (error: Error) => void): void;
  end(): Promise<void>;
}

/** node-postgres's `types` config: the one method a Client consults. */
interface PgTypeOverrides {
  getTypeParser(oid: number, format?: string): (value: string) => unknown;
}

/** node-postgres returns one result per statement, and a bare result for one statement. */
const resultList = (result: PgResult | PgResult[]): PgResult[] =>
  Array.isArray(result) ? result : [result];

/**
 * One Neon connection (the pool, or one client inside a transaction), with the
 * date override passed ON EVERY QUERY.
 *
 * PER QUERY, NOT ONLY PER POOL, and the difference was a production outage.
 * node-postgres gives the first result of a query the client's `types`, but
 * builds each further result of a multi-statement simple query from the QUERY's
 * `types` -- falling back to the global defaults when the query has none.
 * Measured against Neon on 2026-11-25 with only the pool-level override: a
 * single statement returned '2026-01-31'; a three-statement batch returned
 * '2026-01-31', then a Date. `batch` is how `assembleSnapshot` reads, so every
 * Work Order date reached the client as a Date and every save was refused.
 */
function neonConnection(client: Pick<PgClient, 'query'>, types: PgTypeOverrides): PgConnection {
  return {
    async query<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
      const result = await client.query({ text: sql, values: [...params], types });
      return resultList(result)[0]!.rows as T[];
    },
    async batch(statements: readonly string[]): Promise<unknown[][]> {
      if (statements.length === 0) return [];
      // No parameters, so this goes out as ONE simple query and comes back as
      // one result per statement -- which is exactly the shape that needs
      // `types` on the query rather than only on the pool.
      const results = resultList(await client.query({ text: statements.join(';\n'), types }));
      if (results.length !== statements.length) {
        throw new Error(
          `batch: sent ${statements.length} statements, got ${results.length} results`,
        );
      }
      return results.map((r) => r.rows);
    },
    async script(sql: string): Promise<void> {
      await client.query({ text: sql, types });
    },
  };
}

/**
 * Connect to Neon over WebSockets.
 *
 * NOT VERIFIED AGAINST A REAL NEON DATABASE YET -- there are still no
 * credentials to point at. It IS exercised against a real Postgres now:
 * db/concurrency.test.ts drives this function, its pool and its transaction
 * handling through a wsproxy sidecar in CI, because the driver speaks only
 * WebSocket and cannot dial a plain container. So what remains unproven is
 * Neon specifically -- its transport and its pooler -- not this code. What
 * Phase 4 still has to check, in order of how expensive it is to get wrong:
 *
 *   1. `SHOW extra_float_digits` >= 1 and `SHOW default_transaction_isolation` =
 *      'read committed' on the deployed role -- openDb asserts both, so a bad
 *      value is a startup error, but confirm neither is bad. While there, set
 *      the two bounds this code cannot: `lock_timeout` as a connection default
 *      (so autocommit READS are bounded too, not just the locking paths) and
 *      `idle_in_transaction_session_timeout` (so a stalled lock HOLDER is
 *      eventually reaped rather than blocking the queue forever). db/locks.ts
 *      explains why neither belongs in a `SET LOCAL`;
 *   2. a multi-statement `batch()` against the POOLED endpoint (PgBouncer), not
 *      just the direct one;
 *   3. that `pg_advisory_xact_lock` still serialises writers THROUGH that
 *      pooler. Transaction-scoped is the right choice for PgBouncer and the
 *      race is covered on a direct connection, but point db/concurrency.test.ts
 *      at the pooled endpoint and watch it stay green;
 *   4. that the pool's 'error' listener below is reached rather than the process
 *      dying on an idle-connection drop.
 *
 * No `webSocketConstructor` is configured: `@neondatabase/serverless` uses the
 * global `WebSocket`, which Node has had since v22 and every Vercel runtime has.
 *
 * POOL LIFETIME IS PHASE 2'S DECISION, not settled here. Nothing calls
 * `StateStore.close()` on Vercel, so a module-scoped pool outlives the
 * invocation that made it. `app/api/state/route.ts` has to choose: a singleton
 * with `max: 1` reused across warm invocations, or a pool ended per request.
 */
async function openNeon(databaseUrl: string): Promise<PgDatabase> {
  const { Pool, types } = (await import('@neondatabase/serverless')) as unknown as {
    Pool: new (config: { connectionString: string; types: PgTypeOverrides }) => PgPool;
    types: PgTypeOverrides;
  };
  // node-postgres's `types` override, given to the pool AND to every query
  // (`neonConnection`): the pool's copy reaches only the first result of a
  // multi-statement query, which is how the 2026-11-25 outage happened. Never
  // `types.setTypeParser`, which is process-global and would change the answer
  // for any other pg user in the same process.
  const dateAsText: PgTypeOverrides = {
    getTypeParser: (oid, format) =>
      oid === DATE_OID && format !== 'binary' ? keepDateText : types.getTypeParser(oid, format),
  };
  const pool = new Pool({ connectionString: databaseUrl, types: dateAsText });
  // An idle client that errors emits 'error' on the POOL, and an unhandled
  // 'error' event takes the whole process down. Over a serverless WebSocket
  // transport a dropped idle connection is routine rather than exceptional, so
  // this listener is what stops routine housekeeping killing the server.
  pool.on('error', (error) => {
    console.error(`[state] idle Postgres client error: ${error.message}`);
  });
  const direct = neonConnection(pool, dateAsText);
  return {
    ...direct,
    async transact<T>(fn: (tx: PgConnection) => Promise<T>): Promise<T> {
      // One client for the whole transaction. A pooled `pool.query` would send
      // each statement on whichever connection is free, which would put the
      // COMMIT on a different session from the BEGIN.
      const client = await pool.connect();
      const tx = neonConnection(client, dateAsText);
      let broken: Error | undefined;
      try {
        await tx.script('BEGIN');
        const out = await fn(tx);
        await tx.script('COMMIT');
        return out;
      } catch (e) {
        // If the ROLLBACK itself fails, the session is not in a known state and
        // must not go back into the pool: `release()` with no argument would
        // hand the next borrower a connection still inside an aborted
        // transaction. Passing the error destroys it instead. The original
        // failure is still the one that propagates.
        await tx.script('ROLLBACK').catch((rollbackError: unknown) => {
          broken =
            rollbackError instanceof Error ? rollbackError : new Error(String(rollbackError));
        });
        throw e;
      } finally {
        client.release(broken);
      }
    },
    close(): Promise<void> {
      return pool.end();
    },
  };
}

// ---------------------------------------------------------------------------
// Opening
// ---------------------------------------------------------------------------

/**
 * Connect, WITHOUT migrating. Only two callers want this: `openDb` below, and
 * db/schemaParity.test.ts, whose whole job is to compare a database built from
 * schema.sql against one built by the migration chain -- which needs a blank one
 * of each. (Both of that test's databases are in memory, so neither takes the
 * directory lock and the two cannot refuse each other.)
 *
 * Rejects with DataDirLockedError when `dataDir` names a directory something
 * else already has open. THE LOCK IS TAKEN HERE, not in `StateStore.open`,
 * because a directory is a PGlite property rather than a store property:
 * a script can reach a `pglite:<dir>` target straight through `openDb`, and a
 * check living one layer up would have left it able to write into a directory
 * a dev server was already serving from.
 */
export function connect(options: OpenOptions = {}): Promise<PgDatabase> {
  if (options.databaseUrl) {
    try {
      assertTlsUrl(options.databaseUrl);
    } catch (err) {
      return Promise.reject(err);
    }
    return openNeon(options.databaseUrl);
  }
  return openPglite(options.dataDir);
}

/**
 * Refuse a remote `DATABASE_URL` that would not use TLS.
 *
 * `sslmode=disable`, `allow` and `prefer` all permit (or fall back to) a
 * plaintext connection, which for a host that is not this machine puts the
 * dataset and the credentials on the wire. Loopback hosts stay allowed (a local
 * Postgres in dev); PGlite never reaches here. A URL without `sslmode`, or with
 * `require`/`verify-*`, passes. Exported for the test.
 */
export function assertTlsUrl(databaseUrl: string): void {
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    return; // not a URL: the driver reports it
  }
  const mode = (url.searchParams.get('sslmode') ?? '').toLowerCase();
  if (mode !== 'disable' && mode !== 'allow' && mode !== 'prefer') return;
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return;
  throw new Error(
    `DATABASE_URL uses sslmode=${mode} for a non-local host; refusing a connection that may be ` +
      'unencrypted. Use sslmode=require (or stronger).',
  );
}

/** Open (creating if needed), check the two server contracts, and migrate the store. */
export async function openDb(options: OpenOptions = {}): Promise<PgDatabase> {
  const db = await connect(options);
  try {
    await assertExactFloatOutput(db);
    await assertReadCommitted(db);
    await assertIsoDateOutput(db);
    await applyMigrations(db);
  } catch (e) {
    await db.close();
    throw e;
  }
  return db;
}

/**
 * An in-memory Postgres with the full schema applied. For tests and generators.
 *
 * The reason `npm test` needs no network, no server and no account.
 */
export function openMemoryDb(): Promise<PgDatabase> {
  return openDb();
}
