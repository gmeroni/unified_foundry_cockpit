// The server-side store: one Postgres database, opened once per server process.
//
// Same wire contract as the JSON file it replaced two slices ago (a plain
// AppState snapshot), and now four things the file could not do:
//   * a schema -- bad data is rejected by constraints, not by hoping a validator
//     was extended;
//   * atomicity -- a write is one transaction, so a crash mid-write cannot leave
//     a half-written store;
//   * a revision, so two tabs cannot silently overwrite each other;
//   * REAL serialisation of writers. The revision check takes a transaction-
//     scoped advisory lock before it compares, so concurrent writers queue
//     instead of interleaving. This is what a multi-user editor actually needs,
//     and it is why the store is Postgres. `lockRevision` in db/snapshot.ts explains why the obvious
//     `SELECT ... FOR UPDATE` on the meta row is not enough on its own.
//
// BOOTSTRAP IS IN THAT SAME QUEUE, and was not until this branch: two cold
// starts against a never-seeded database both ran db/seed.sql and the loser died
// on `meta`'s primary key, which `open()` rethrows as a failure to start. See
// `bootstrap` below.
//
// EVERY LOCK THIS LAYER TAKES now waits a BOUNDED time and surfaces as
// LockUnavailableError -- db/locks.ts owns the keys, the timeouts and the
// argument for the bound. Which is NOT the same as "nothing here can hang", and
// the difference is worth stating rather than leaving to be discovered:
//   * `has()`, `read()` and `revision()` take no lock, so they take no bound.
//     An ACCESS EXCLUSIVE holder -- a future `ALTER TABLE meta`, a `VACUUM FULL`
//     from maintenance -- still hangs every GET and HEAD indefinitely. db/
//     concurrency.test.ts's barrier relies on exactly that to hold for 15s.
//   * a stalled lock HOLDER is not bounded either; only the queue behind it is.
// Both want the same fix and it is the same fix: settings on the connection
// itself (`lock_timeout` and `idle_in_transaction_session_timeout` as startup
// defaults), which lives with the pool that db/pg.ts hands to Phase 2.
// db/locks.ts's header carries the detail.
//
// NO LOCAL FILE, AND NO FILESYSTEM BOOTSTRAP. The store is a service now (Neon
// in production, an embedded PGlite database in tests and offline dev), so
// there is no directory to create and no `data/cockpit-state.json` to import --
// that import existed to carry the old JSON store into a new database once, and
// its window has closed. A configured database is never filled by the app: it
// is restored from a Neon point-in-time restore or a Neon branch.
//
// AND NOW THE CODE AGREES WITH THAT SENTENCE. It did not: `bootstrap` filled ANY
// empty store from db/seed.sql, so a production Neon branch that happened to be
// empty was quietly populated with the eight-project DEMO dataset -- an implicit,
// unconfirmed act, four lines under a paragraph promising the opposite. The rule
// now is `shouldAutoSeed`: auto-seed only into the embedded PGlite store, and an
// empty CONFIGURED database is an EmptyStoreError rather than an invitation. That
// function's header argues the discriminator, including why it is not
// `VERCEL_ENV`.

import { readFileSync } from 'node:fs';
import {
  reportingLockTimeouts,
  STARTUP_LOCK_TIMEOUT_MS,
  withAdvisoryLock,
  WRITE_LOCK,
  WRITE_LOCK_TIMEOUT_MS,
} from './locks.ts';
import {
  brokenEffects,
  describeIntegrityProblem,
  recordedEffects,
  type MigrationEffect,
} from './integrity.ts';
import { openDb, SEED_FILE, type PgDatabase, type Queryable } from './pg.ts';
import {
  assembleSnapshot,
  hasSnapshot,
  lockRevision,
  readRevision,
  writeSnapshot,
} from './snapshot.ts';
import type { RevisionedSnapshot } from './snapshot.ts';
import type { AppState } from '../src/domain/types.ts';

export interface StoreOptions {
  /**
   * Postgres connection string, normally `DATABASE_URL`. Absent => the embedded
   * PGlite database, which is what `npm test`, CI and offline dev use.
   */
  databaseUrl?: string;
  /**
   * PGlite storage directory. Absent => in memory. Ignored when `databaseUrl` is
   * set. EXCLUSIVE while open -- a second `open()` on the same directory rejects
   * with db/pg.ts's DataDirLockedError instead of quietly forking the database.
   */
  dataDir?: string;
  /** Where to report what bootstrap did. Defaults to console.log. */
  log?: (message: string) => void;
  /**
   * May an EMPTY store be filled from `db/seed.sql`?
   *
   * Defaults to `databaseUrl === undefined`: yes for the embedded PGlite
   * database, no for any real Postgres. `shouldAutoSeed` below is the rule and
   * the reason.
   *
   * SET IT EXPLICITLY ONLY WITH A REASON. `true` alongside a `databaseUrl` has
   * exactly one caller -- db/concurrency.test.ts, whose entire subject is the
   * locked seed path, and which refuses to run against anything but the
   * committed seed. `false` without one has exactly one caller --
   * db/store.test.ts, which needs the refusal to be reachable somewhere a test
   * can run without a Postgres service.
   */
  autoSeed?: boolean;
}

/**
 * The one sentence a human gets when the store is empty and this process is not
 * allowed to fill it.
 *
 * A CONSTANT, and exported, because it is the one piece of a boot failure that is
 * SAFE TO RENDER. server/state.ts sends driver messages to the server log and
 * only a reference to the page, for the reason its own comment gives: a driver's
 * failure names the endpoint, the role or the path it could not reach, and the
 * page body is what ends up in a pasted screenshot. This string names none of
 * those -- it is written here, in full, and interpolates nothing. Being a
 * constant is what makes that checkable by reading rather than by trusting.
 */
export const EMPTY_STORE_REMEDY =
  'This database is empty, and a configured database is never seeded automatically. ' +
  'Restore it from a Neon point-in-time restore or a Neon branch, then reload.';

/**
 * MAY THIS PROCESS SEED AN EMPTY STORE? Exported so the rule can be tested as a
 * rule, and so it reads as a policy rather than as an `if` buried in `bootstrap`.
 *
 * THE RULE: auto-seed only into the embedded PGlite store. A set `databaseUrl`
 * means a real Postgres, and an empty real Postgres is an ERROR rather than an
 * invitation.
 *
 * WHAT WENT WRONG WITHOUT IT. `bootstrap` filled ANY empty store from
 * db/seed.sql, so a production Neon branch that happened to be empty got quietly
 * populated with the eight-project DEMO dataset. Nobody has ever wanted that.
 * Worse, it does not look like a failure: eight projects with plausible euro
 * figures render exactly like a working deployment, and the header of this file
 * already said that a configured database is never filled by the app, while the
 * code contradicted it four lines later.
 *
 * WHY `databaseUrl` AND NOT `VERCEL_ENV`, which is the discriminator you would
 * reach for first. Three reasons, in order of how badly the alternative fails:
 *
 *   1. IT FAILS OPEN. `VERCEL_ENV` is not injected unless the project has
 *      "Enable access to System Environment Variables" ticked. Untick it, or
 *      deploy from anywhere that is not Vercel, and a rule reading
 *      `VERCEL_ENV !== 'production'` takes the PERMISSIVE branch -- against
 *      production. A safety rule whose failure mode is "seed the real database"
 *      is the wrong shape whatever its logic. `databaseUrl` cannot go missing
 *      when it matters: it is the thing that makes the connection at all.
 *   2. IT DESCRIBES THE WRONG THING. What makes a store precious is not where
 *      the code runs, it is which database the connection string points at.
 *      `VERCEL_ENV` is unset for a `node scripts/*.mjs` run, for a CI job, and
 *      for a local dev server with real credentials exported -- all of which can
 *      hold the production URL. (`vercel env pull` defaults to the Development
 *      environment's values, so that last one takes a deliberate
 *      `--environment=production`; deliberate is not the same as impossible, and
 *      it is exactly what someone debugging production data types.)
 *   3. THE PREVIEW CARVE-OUT IS EMPTY ANYWAY. The tempting exception is "let
 *      preview deployments auto-seed the demo data", and it turns out to have
 *      almost no cases in it. Neon's Vercel integration gives each preview
 *      deployment its own branch, and a Neon branch is COPY-ON-WRITE from its
 *      parent: it arrives holding the parent's data and schema. So a preview
 *      branch is not empty, `has()` returns true, and `bootstrap` never reaches
 *      the seed either way. The only way a preview branch IS empty is if its
 *      parent is empty -- which means production is empty, which is the one
 *      moment you least want demo rows appearing. Refusing there is the better
 *      outcome: the deployment says "restore the database" instead of rendering
 *      eight fake projects that look like a successful deploy.
 *
 * AND IT IS THE DISCRIMINATOR THE REST OF THE LAYER ALREADY USES. db/pg.ts picks
 * a driver on it, server/state.ts states it as "one rule", data/README.md
 * tabulates it. A second, different discriminator for "is this database
 * precious" would mean the code answers "which database" one way and "how
 * careful should I be" another -- and the two would disagree in precisely the
 * dangerous case.
 */
export function shouldAutoSeed(options: StoreOptions): boolean {
  return options.autoSeed ?? options.databaseUrl === undefined;
}

/**
 * The store is empty and this process may not fill it.
 *
 * TWO RAISE SITES, one condition. `open()` raises it when the database is
 * already empty as the process starts, so the server does not start. And
 * `bootSnapshot` in server/state.ts raises it when a database that opened fine
 * is empty by the time a request reads it -- a Neon branch reset, a
 * point-in-time restore, a TRUNCATE. The store is pinned for the life of the
 * process, so the second is not covered by the first; that module's comment has
 * the chain. Same error because it is the same fact about the same database, and
 * the same remedy fixes it.
 *
 * CARRIES NOTHING FROM THE OPTIONS. No URL, no host, no role, no path -- the
 * message is `EMPTY_STORE_REMEDY` and nothing else, which is what lets
 * server/state.ts render it instead of hiding it behind a reference like every
 * other boot failure.
 *
 * Plain fields rather than TypeScript parameter properties, the same as
 * StaleRevisionError and LockUnavailableError and for the same reason:
 * everything under `db/` has to run under bare `node file.ts` (type stripping
 * only, no build step). db/portability.test.ts enforces it. There are no fields
 * here to declare, which is the point -- the shape is deliberately empty.
 */
export class EmptyStoreError extends Error {
  constructor() {
    super(EMPTY_STORE_REMEDY);
    this.name = 'EmptyStoreError';
  }
}

/**
 * Recognise the refusal WITHOUT `instanceof`, for the third time in this layer
 * and for the same reason: Next compiles server code into two module graphs and
 * this module is reached through both, so there are two `EmptyStoreError`
 * classes. `isStaleRevisionError` below and `isLockUnavailableError` in
 * db/locks.ts carry the full argument.
 *
 * `name` alone here, because the class deliberately has no own fields to check.
 * That is weaker than the other two guards, and it is the strongest identity
 * this error has: a plain object someone happened to name `EmptyStoreError`
 * would satisfy it. Nothing in this repo throws one, and the consequence of a
 * false positive is a boot page that says "restore the database" -- not a lost
 * write, which is what the other two are protecting.
 */
export function isEmptyStoreError(e: unknown): e is EmptyStoreError {
  if (e instanceof EmptyStoreError) return true;
  return (
    typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'EmptyStoreError'
  );
}

/**
 * Who sent a snapshot write and what it changed, for its `state_write_log` row
 * (db/migrations/0021_state_write_log.sql). Every field is optional: a caller
 * that measured nothing (a script, a test) still leaves a row, with NULLs.
 */
export interface WriteAudit {
  /** The revision the change was measured against, or null. */
  readonly basis?: number | null;
  /** The `app_user` key of the session that sent it, or null. */
  readonly actor?: string | null;
  /** Change categories (`ChangeUnit.what`), never values; null when unmeasured. */
  readonly units?: readonly string[] | null;
}

/**
 * The durable record of one committed write, inserted in the SAME transaction
 * as the write, so the two commit or roll back together.
 */
async function recordWrite(tx: Queryable, revision: number, audit: WriteAudit): Promise<void> {
  const basis = audit.basis ?? null;
  await tx.query(
    `INSERT INTO state_write_log (written_at, revision, basis, actor_sub, units, exact)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
    [
      new Date().toISOString(),
      revision,
      basis,
      audit.actor ?? null,
      audit.units === undefined || audit.units === null ? null : JSON.stringify(audit.units),
      basis !== null && revision === basis + 1,
    ],
  );
}

export class StateStore {
  readonly db: PgDatabase;
  private readonly log: (message: string) => void;
  private readonly autoSeed: boolean;
  /**
   * The migration effects this database has recorded (db/integrity.ts), read
   * once at open: migrations apply only there, so the list cannot grow while
   * the store is open.
   */
  private effects: readonly MigrationEffect[] = [];

  private constructor(db: PgDatabase, log: (message: string) => void, autoSeed: boolean) {
    this.db = db;
    this.log = log;
    this.autoSeed = autoSeed;
  }

  /**
   * Connect, migrate, and seed if the store is empty AND this process is allowed
   * to -- `shouldAutoSeed` above is that rule. An empty store it may not seed is
   * an EmptyStoreError, so the server does not start on one.
   *
   * A static factory because connecting is asynchronous and a constructor
   * cannot be. Callers get a store that is ready to serve, rather than one that
   * might still be applying migrations.
   */
  static async open(options: StoreOptions = {}): Promise<StateStore> {
    const log = options.log ?? ((m) => console.log(`[state] ${m}`));
    const db = await openDb({ databaseUrl: options.databaseUrl, dataDir: options.dataDir });
    const store = new StateStore(db, log, shouldAutoSeed(options));
    try {
      await store.bootstrap();
    } catch (e) {
      await db.close();
      throw e;
    }
    await store.watchIntegrity();
    return store;
  }

  /**
   * Read which migration effects apply here, and report any already gone.
   * Never throws: see db/integrity.ts, "WHO RUNS IT".
   */
  private async watchIntegrity(): Promise<void> {
    try {
      this.effects = await recordedEffects(this.db);
    } catch (e) {
      console.error('[integrity] could not read the recorded migrations:', e);
      return;
    }
    await this.reportIntegrity();
  }

  /**
   * Log one `[integrity]` error per migration effect that no longer holds.
   * Run at open and after every committed snapshot write, the path that once
   * emptied a migration's table. Never throws: the write it follows has
   * already committed, and a failed check must not turn that into an error.
   */
  private async reportIntegrity(): Promise<void> {
    if (this.effects.length === 0) return;
    try {
      for (const problem of await brokenEffects(this.db, this.effects)) {
        console.error(describeIntegrityProblem(problem));
      }
    } catch (e) {
      console.error('[integrity] the check could not run:', e);
    }
  }

  /**
   * Populate a brand-new EMBEDDED database, once, from `db/seed.sql` -- the demo
   * dataset. If that file is missing, the store stays empty and GET answers 204
   * (the client then seeds it on first write).
   *
   * A CONFIGURED DATABASE IS NEVER FILLED HERE. `shouldAutoSeed` carries the
   * rule and the argument; what it means for this method is that the FIRST thing
   * an empty store meets is a refusal, not a seed. Raised before the seed file is
   * even read, so nothing about the outcome depends on whether db/seed.sql
   * happens to be present in the deployment bundle.
   *
   * THE LOCK BELOW IS NOW UNREACHABLE ON THE PATH THAT REMAINS, and saying so is
   * better than leaving the next reader to assume it is load-bearing. The race it
   * exists for is two openers of ONE database both seeing `has() === false`.
   * After this rule, the only openers that seed are PGlite ones, and two PGlite
   * openers are never one database -- for two different reasons now, and the
   * second one is the stronger. In-memory stores are per module instance, so
   * there is nothing to share. And a `dataDir` is EXCLUSIVE: db/pg.ts takes a
   * lockfile before PGlite opens the directory, so the second opener is refused
   * with DataDirLockedError and never reaches this method at all. Until this
   * branch it was refused by nothing -- two opens produced two independent
   * databases that silently diverged, which is what data/README.md's "Two
   * servers, one directory" measured. Either way the lock cannot fire here.
   *
   * It stays for two reasons, neither of them sentiment. It is the only thing
   * making the primitive correct for a caller that IS allowed to seed a real
   * Postgres, which db/concurrency.test.ts is; and removing it would delete the
   * only test in the repo that can prove the seed path is race-safe. It costs
   * one advisory lock on a path that runs once per process.
   *
   * IT USED TO CLAIM A THIRD REASON -- "Phase 4's data load is the next one" --
   * and that caller does not exist. Corrected rather than deleted, because a comment
   * naming a caller that is not there is the same defect as an `instanceof` that
   * cannot match, and this file argues against that one three times.
   *
   * LOCKED, AND RE-CHECKED INSIDE THE LOCK, for the reason `applyMigrations`
   * already is: on a serverless deployment "one process starts up" is really
   * "several invocations start up at once", and on Vercel concurrent cold starts
   * against a database nobody has seeded yet are routine. Both would see
   * `has() === false`, both would run db/seed.sql, and the loser would die on
   * `meta`'s primary key -- the first statement in that file is a plain
   * `INSERT INTO meta (id, ...) VALUES (1, ...)`. `open()` rethrows, so THE
   * SERVER DOES NOT START. Not data loss; a startup failure, and one that only
   * looks latent because the Next.js route handler has not landed yet.
   *
   * THE DOUBLE-CHECK IS THE FIX, not the lock. A lock alone just makes the two
   * seeds sequential, and a sequential duplicate INSERT fails exactly the same
   * way. What makes the loser safe is re-reading `hasSnapshot` AFTER it gets the
   * lock, where it can finally see the winner's committed row, and then doing
   * nothing.
   *
   * On WRITE_LOCK rather than a key of its own: seeding inserts the same
   * `meta` id = 1 row a `write()` does, so a bootstrap racing a concurrent
   * writer has to be in the SAME queue as that writer or the primary key
   * collides anyway. One queue, one row.
   *
   * The unlocked `has()` above stays as the fast path -- every restart after the
   * first answers it with one cheap read and never opens a transaction. It is an
   * optimisation, and it is allowed to be wrong; the check inside the lock is
   * the one that has to be right.
   */
  private async bootstrap(): Promise<void> {
    if (await this.has()) return;
    if (!this.autoSeed) throw new EmptyStoreError();
    let seed: string;
    try {
      seed = readFileSync(SEED_FILE, 'utf8');
    } catch {
      return;
    }
    const seeded = await this.db.transact((tx) =>
      withAdvisoryLock(tx, WRITE_LOCK, STARTUP_LOCK_TIMEOUT_MS, async () => {
        if (await hasSnapshot(tx)) return false;
        await tx.script(seed);
        return true;
      }),
    );
    // `=== false` rather than `!seeded`, because the value has been through a
    // cast: PGlite's own `transaction()` is typed `Promise<T | undefined>` and
    // db/pg.ts asserts the undefined away. Only an explicit false means "someone
    // else got there first"; anything else means the script above ran.
    if (seeded === false) {
      this.log('another process seeded this database first; nothing to do');
      return;
    }
    this.log(`new database seeded from db/seed.sql at revision ${await this.revision()}`);
  }

  /** True once the store holds a snapshot. */
  has(): Promise<boolean> {
    return hasSnapshot(this.db);
  }

  read(): Promise<RevisionedSnapshot> {
    return assembleSnapshot(this.db);
  }

  revision(): Promise<number> {
    return readRevision(this.db);
  }

  /**
   * Replace the snapshot and return the new revision.
   *
   * `expectedRevision` is the optimistic-concurrency check: pass the revision the
   * client last saw and the write is refused (StaleRevisionError) if the store
   * has moved on. The comparison happens INSIDE the transaction and under a
   * lock, so it cannot race a concurrent writer -- a second writer blocks until
   * the first commits, then reads the revision the first wrote and refuses its
   * own stale write. Pass undefined to force the write: forced still means
   * current + 1, never a reset.
   *
   * Throws LockUnavailableError instead if the queue in front of it never
   * cleared. That is a DIFFERENT condition from StaleRevisionError and db/api.ts
   * answers it differently (503, not 409) -- read the comment there before
   * collapsing the two.
   *
   * THE WHOLE BODY IS WRAPPED, not just `lockRevision`. The bound `lockRevision`
   * sets is `lock_timeout`, which is transaction-scoped: it is still in force
   * over `writeSnapshot`'s fifteen DELETEs and their inserts, long after the
   * advisory lock has been granted. A concurrent migration holding ACCESS
   * EXCLUSIVE on one of those tables would abort a DELETE with the same 55P03,
   * and without this it would arrive as a raw driver error and be answered 400 --
   * "your snapshot violates the schema", about data that is fine.
   *
   * NO ADVISORY KEY IS NAMED HERE. This wrapper takes no lock; it only catches
   * what a stall after `lockRevision` raises, and by then the wait was for a
   * table or a row rather than for WRITE_LOCK. `lockRevision`'s own wrapper
   * still names the key when the key is what was waited on, and an error it
   * already translated passes through this one untouched.
   */
  async write(data: AppState, expectedRevision?: number, audit: WriteAudit = {}): Promise<number> {
    const revision = await this.db.transact((tx) =>
      reportingLockTimeouts(WRITE_LOCK_TIMEOUT_MS, undefined, async () => {
        const { revision: current, schemaVersion } = await lockRevision(tx);
        if (expectedRevision !== undefined && expectedRevision !== current) {
          throw new StaleRevisionError(expectedRevision, current);
        }
        // A client BEHIND ON SCHEMA must not write. writeSnapshot clears every
        // table in CLEAR_ORDER and re-inserts from `data`, so a snapshot that
        // predates a table simply deletes it -- which is how production lost 31
        // `resource_quarter` rows on 2026-09-10 (db/snapshot.ts's LockedMeta
        // carries the full account). The revision check cannot see it: that
        // client's revision was CURRENT the whole time.
        //
        // Refused rather than upgraded here. Deriving the missing dimension
        // server-side would mean a second copy of a rule that already has two
        // (db/migrations/0003_resource_quarter.sql, src/state/migrations.ts's
        // migrateV9toV10), and the derivation is lossy --
        // `allocation` is sparse, so "on the roster at 0 FTE" is indistinguishable
        // from "not on the roster". Refusing sends the client down the 409 path it
        // already has: refetch, adopt the newer snapshot, keep working. Its next
        // write then carries the field.
        if (data.schemaVersion < schemaVersion) {
          throw new StaleSchemaError(data.schemaVersion, schemaVersion);
        }
        const written = await writeSnapshot(tx, data, current + 1);
        await recordWrite(tx, written, audit);
        return written;
      }),
    );
    await this.reportIntegrity();
    return revision;
  }

  close(): Promise<void> {
    return this.db.close();
  }
}

/**
 * A PUT built on a snapshot the store has already moved past. Answered with 409.
 *
 * Plain fields rather than TypeScript parameter properties: everything under
 * `db/` has to run under `node file.ts` (type stripping only, no build step),
 * and stripping cannot rewrite `constructor(readonly x: number)`.
 */
export class StaleRevisionError extends Error {
  readonly expected: number;
  readonly actual: number;

  constructor(expected: number, actual: number) {
    super(`stale revision: client had ${expected}, store is at ${actual}`);
    this.name = 'StaleRevisionError';
    this.expected = expected;
    this.actual = actual;
  }
}

/**
 * A PUT from a client whose `schemaVersion` is BELOW the store's. Answered with
 * 409, deliberately the same status as a stale revision: both mean "your basis
 * is out of date", and the client already knows how to recover from that one --
 * refetch, adopt, carry on. A 400 would be wrong in a way that is worse than
 * unhelpful: src/state/persistence.ts re-sends on every later edit, so an
 * invalid-snapshot answer makes the session permanently unsaveable, which
 * db/migrations/0003_resource_quarter.sql already warned about in writing.
 *
 * Plain fields, for the same type-stripping reason as StaleRevisionError.
 */
export class StaleSchemaError extends Error {
  readonly clientSchema: number;
  readonly storeSchema: number;

  constructor(clientSchema: number, storeSchema: number) {
    super(
      `stale schema: client snapshot is v${clientSchema}, store is at v${storeSchema}. ` +
        'Writing it would DELETE every table the client does not know about.',
    );
    this.name = 'StaleSchemaError';
    this.clientSchema = clientSchema;
    this.storeSchema = storeSchema;
  }
}

/** Name-based, for exactly the reason `isStaleRevisionError` below explains. */
export function isStaleSchemaError(e: unknown): e is StaleSchemaError {
  if (e instanceof StaleSchemaError) return true;
  return (
    typeof e === 'object' &&
    e !== null &&
    (e as { name?: unknown }).name === 'StaleSchemaError' &&
    typeof (e as { clientSchema?: unknown }).clientSchema === 'number' &&
    typeof (e as { storeSchema?: unknown }).storeSchema === 'number'
  );
}

/**
 * Recognise a stale-revision refusal WITHOUT `instanceof`, and this is not
 * defensive style — `instanceof` is wrong here and the browser tests proved it.
 *
 * Next compiles server code into two module graphs, one for Server Components
 * and one for Route Handlers. app/boot-gate.tsx reaches this file through the
 * first and app/api/state/route.ts through the second, so there are two copies
 * of the module and therefore two distinct StaleRevisionError classes. The store
 * instance is shared (server/state.ts pins it to globalThis), so a 409 raised by
 * the Server Component's copy was tested against the Route Handler's class,
 * failed, and fell through to the 400 branch. The losing tab then got
 * "invalid snapshot" instead of "someone else committed first", and reloaded
 * nothing.
 *
 * `name` is the identity that survives a duplicated module — the same reason
 * Node ships `util.types.isNativeError` rather than telling callers to use
 * `instanceof` across realms.
 */
export function isStaleRevisionError(e: unknown): e is StaleRevisionError {
  if (e instanceof StaleRevisionError) return true;
  return (
    typeof e === 'object' &&
    e !== null &&
    (e as { name?: unknown }).name === 'StaleRevisionError' &&
    typeof (e as { expected?: unknown }).expected === 'number' &&
    typeof (e as { actual?: unknown }).actual === 'number'
  );
}
