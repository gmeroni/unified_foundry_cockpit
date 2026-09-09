// Postgres connections + the forward-only migration runner.
//
// TWO DRIVERS, ONE DIALECT. The SQL in this repo is plain Postgres, so the only
// thing that changes between them is who executes it:
//
//   * @electric-sql/pglite -- Postgres compiled to WASM, running in this
//     process. No install, no server, no network, no account. It is what
//     `npm test` and CI use (the direct replacement for the old in-memory
//     SQLite database) and what `npm run dev` uses when DATABASE_URL is unset,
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
// WHY NOT node:sqlite ANY MORE. Slice 2 chose it for three properties of one
// laptop: no native build, no node-gyp, no Python. None of them apply on Vercel,
// whose filesystem is ephemeral and per-invocation, and the app is becoming
// multi-user -- which SQLite serves with a single writer behind a busy-timeout
// and Postgres serves with real locking. See data/README.md.

import { readdirSync, readFileSync } from 'node:fs';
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
 * The read surface db/snapshot.ts needs. Implemented by both drivers below and,
 * read-only, by db/sqliteSource.ts -- which is how one mapper can read the old
 * SQLite store and the new Postgres one without a second copy of itself.
 */
export interface Queryable {
  /** One parameterised statement, `$1..$n`. Returns its rows. */
  query<T>(sql: string, params?: readonly unknown[]): Promise<T[]>;
  /**
   * Several PARAMETERLESS statements, in one round trip where the driver can do
   * that, returning one row array per statement in order. Assembling a snapshot
   * is 14 `SELECT`s; over a network that is the difference between 14 latencies
   * and one. They also arrive as ONE implicit transaction, so a snapshot cannot
   * straddle a concurrent write the way 14 separate pooled queries could.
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
 * no half-created tables behind -- the SQLite version relied on the same thing.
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
      throw new Error(`migration ${id} failed: ${e instanceof Error ? e.message : String(e)}`);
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
    PGlite: { create(dataDir?: string): Promise<PgliteInstance> };
  };
  const pg = await PGlite.create(dataDir);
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
    close(): Promise<void> {
      return pg.close();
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
interface PgClient {
  query(sql: string, params?: readonly unknown[]): Promise<PgResult | PgResult[]>;
  /** Pass an error to DESTROY the client instead of returning it to the pool. */
  release(destroyBecause?: Error): void;
}
interface PgPool {
  connect(): Promise<PgClient>;
  query(sql: string, params?: readonly unknown[]): Promise<PgResult | PgResult[]>;
  on(event: 'error', listener: (error: Error) => void): void;
  end(): Promise<void>;
}

/** node-postgres returns one result per statement, and a bare result for one statement. */
const resultList = (result: PgResult | PgResult[]): PgResult[] =>
  Array.isArray(result) ? result : [result];

function neonConnection(client: Pick<PgClient, 'query'>): PgConnection {
  return {
    async query<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
      const result = await client.query(sql, params);
      return resultList(result)[0]!.rows as T[];
    },
    async batch(statements: readonly string[]): Promise<unknown[][]> {
      if (statements.length === 0) return [];
      // No parameters, so this goes out as ONE simple query and comes back as
      // one result per statement.
      const results = resultList(await client.query(statements.join(';\n')));
      if (results.length !== statements.length) {
        throw new Error(
          `batch: sent ${statements.length} statements, got ${results.length} results`,
        );
      }
      return results.map((r) => r.rows);
    },
    async script(sql: string): Promise<void> {
      await client.query(sql);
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
  const { Pool } = (await import('@neondatabase/serverless')) as unknown as {
    Pool: new (config: { connectionString: string }) => PgPool;
  };
  const pool = new Pool({ connectionString: databaseUrl });
  // An idle client that errors emits 'error' on the POOL, and an unhandled
  // 'error' event takes the whole process down. Over a serverless WebSocket
  // transport a dropped idle connection is routine rather than exceptional, so
  // this listener is what stops routine housekeeping killing the server.
  pool.on('error', (error) => {
    console.error(`[state] idle Postgres client error: ${error.message}`);
  });
  const direct = neonConnection(pool);
  return {
    ...direct,
    async transact<T>(fn: (tx: PgConnection) => Promise<T>): Promise<T> {
      // One client for the whole transaction. A pooled `pool.query` would send
      // each statement on whichever connection is free, which would put the
      // COMMIT on a different session from the BEGIN.
      const client = await pool.connect();
      const tx = neonConnection(client);
      let broken: Error | undefined;
      try {
        await client.query('BEGIN');
        const out = await fn(tx);
        await client.query('COMMIT');
        return out;
      } catch (e) {
        // If the ROLLBACK itself fails, the session is not in a known state and
        // must not go back into the pool: `release()` with no argument would
        // hand the next borrower a connection still inside an aborted
        // transaction. Passing the error destroys it instead. The original
        // failure is still the one that propagates.
        await client.query('ROLLBACK').catch((rollbackError: unknown) => {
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
 * of each.
 */
export function connect(options: OpenOptions = {}): Promise<PgDatabase> {
  return options.databaseUrl ? openNeon(options.databaseUrl) : openPglite(options.dataDir);
}

/** Open (creating if needed), check the two server contracts, and migrate the store. */
export async function openDb(options: OpenOptions = {}): Promise<PgDatabase> {
  const db = await connect(options);
  try {
    await assertExactFloatOutput(db);
    await assertReadCommitted(db);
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
 * The direct replacement for the old `openMemoryDb()` on `:memory:` SQLite, and
 * the reason `npm test` needs no network, no server and no account.
 */
export function openMemoryDb(): Promise<PgDatabase> {
  return openDb();
}
