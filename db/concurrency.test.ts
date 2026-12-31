// The proof that two writers actually serialise -- the only tests in this repo
// that can fail when the write lock is wrong.
//
// Everything else runs on PGlite: Postgres compiled to WASM behind a SINGLE
// connection. Two `store.write()` calls issued together are queued by the driver
// and never overlap inside the server, so no PGlite test can produce the race
// db/snapshot.ts's `lockRevision` exists to prevent. db/store.test.ts says so in
// its own comment. Postgres was chosen for exactly this guarantee
// and, until this file, the guarantee had no test.
//
// WHAT BREAKS WITHOUT `pg_advisory_xact_lock`, which is the specific defect
// these tests are shaped around. `writeSnapshot` DELETEs the `meta` row and
// re-inserts it, so the row `SELECT ... FOR UPDATE` locked is destroyed by the
// transaction holding the lock. Under READ COMMITTED the second writer wakes,
// finds the row gone, reads ZERO rows, and `lockRevision` falls through to 0:
//   * a forced write (no If-Match -- what the bootstrap path sends) then passes
//     the comparison and writes revision 1 over revision N+1. A lost update,
//     answered 200, with the counter running BACKWARDS;
//   * a conditional write is still refused, but it is told the store is at 0
//     when the store is at N+1, and db/api.ts puts that number straight into the
//     409 body for the client to adopt.
//
// SO THE OBVIOUS ASSERTION IS NOT ENOUGH, and which assertion catches the bug
// depends on where the store already stands. Say the store is at revision R and
// both writers send `If-Match: R`:
//   * R > 0 -- the loser's `expected R !== 0`, so it IS refused. The count
//     assertion passes and the BROKEN code slips through it. What catches it is
//     the loser being told the store is at 0 when it is at R+1.
//   * R = 0 -- a freshly seeded store, because db/seed.sql sets revision 0. Now
//     the loser's `expected 0 === current 0` passes too, so BOTH writers commit
//     and one snapshot is erased under a 200. The count assertion catches that.
// Both regimes are live below: round one of the first test starts at whatever
// the store holds, later rounds are always R > 0. Recorded because it is
// counter-intuitive, and because it is what actually happened -- against the
// pre-fix guard the file failed on round one with `committed: 2, refused: 0`,
// and the `actual`-is-a-lie assertions were demonstrated by the two tests
// further down rather than by the first one.
//
// HOW THE OVERLAP IS FORCED rather than hoped for. A third session holds ACCESS
// EXCLUSIVE on `meta` while both writers start, so both are parked inside
// Postgres before either can read a revision. The test then waits for two
// backends to show up as blocked in `pg_locks` -- direct evidence from the
// server that two transactions are open at once, which is the one thing PGlite
// can never show -- and fails if they never do. Releasing the barrier starts the
// race from the same state every run.
//
// GETTING A REAL POSTGRES ON THE WIRE. `@neondatabase/serverless` is the driver
// the deployed app uses and it speaks only WebSocket -- there is no `node:net`
// in it -- so it cannot dial a plain Postgres container directly.
// TEST_DATABASE_WS_PROXY points at the `wsproxy` sidecar CI runs beside the
// database. With it unset the driver keeps its Neon defaults, so this same file
// runs unchanged against a real Neon branch, which is what Phase 4 needs.
//
// ---------------------------------------------------------------------------
// THREE MORE THINGS ONLY A REAL POSTGRES CAN FAIL, added after the write lock
// and for the same reason -- they were argued in a comment and tested nowhere.
//
// 1. THE SEED PATH HAD NO LOCK. `StateStore.bootstrap` read `has()` and then ran
//    db/seed.sql, whose first statement is a plain `INSERT INTO meta (id, ...)
//    VALUES (1, ...)`. Two processes opening the same freshly-migrated empty
//    database both saw `has() === false`, both ran the seed, and the loser died
//    on `meta`'s primary key -- which `open()` rethrows, so THE SERVER DOES NOT
//    START. `applyMigrations` had been hardened against exactly this shape; the
//    seed had not. The suite below is deliberately not satisfied by "the store
//    ended up seeded once": the winner leaves it that way either fix or no fix.
//    What it asserts is that BOTH `open()` calls returned a usable store.
//
// 2. EVERY LOCK WAITED FOREVER. `pg_advisory_xact_lock` with no `lock_timeout`
//    means one writer stalled mid-transaction queues every other writer behind
//    it, each holding a pooled connection, until the pool is gone and the route
//    stops answering. The proof parks a writer behind a lock nothing will
//    release and asserts it comes back BOUNDED and named -- which is also what
//    establishes that `lock_timeout` reaches an ADVISORY lock at all, something
//    the Postgres manual leaves to inference ("a table, index, row, or other
//    database object"). Strip the timeout and that test does not fail an
//    assertion, it never settles: it dies on the vitest timeout, which is the
//    honest shape of the defect.
//
// 3. AND THE WART FIX (2) LEFT BEHIND. `lock_timeout` is transaction-scoped, so
//    it outlives the lock acquisition and covers `writeSnapshot`'s fifteen
//    DELETEs too. A stall THERE raised the same 55P03 from outside any
//    advisory-lock wrapper, and db/api.ts answered it 400 -- "your snapshot
//    violates the schema", about data that is fine. Covered by a barrier on
//    `estimate` rather than `meta`, because `lockRevision` never reads that one:
//    the writer gets its lock, passes the comparison, and only then hits a wall.
//
// 4. AND THE POLICY THAT NOW GUARDS ALL THREE. `bootstrap` seeded ANY empty
//    store from db/seed.sql, so a production Neon branch that happened to be
//    empty was quietly filled with the eight-project DEMO dataset -- a failure
//    that renders as a working deployment. `shouldAutoSeed` in db/store.ts
//    restricts that to the embedded PGlite store; an empty CONFIGURED database
//    is an EmptyStoreError naming a Neon restore. The refusal is provable
//    on PGlite (db/store.test.ts, via `autoSeed: false`), but its DEFAULT -- a
//    `databaseUrl` and nothing else, through the real driver, which is what
//    server/state.ts passes -- is only provable here.
//
//    IT ALSO MADE THE OTHER THREE OPT IN. Every store in this file now goes
//    through `openSeedable`, and that is not a workaround: it is the audit. The
//    exemption is an argument in a test file, so nothing ambient can grant it,
//    and server/state.ts passing nothing is the whole of the production case.
//
// ---------------------------------------------------------------------------
//
// A DATABASE OF ITS OWN for the bootstrap tests, created and dropped by them.
// "Freshly migrated and empty" is the whole precondition, and it cannot be faked
// by emptying `meta` in the shared throwaway -- db/seed.sql only INSERTs, so it
// would collide with every other table's rows instead of the one row under test.

import { neonConfig } from '@neondatabase/serverless';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { LockUnavailableError, WRITE_LOCK, WRITE_LOCK_TIMEOUT_MS } from './locks.ts';
import { connect, openDb, type PgDatabase } from './pg.ts';
import { assembleSnapshot, hasSnapshot, writeSnapshot } from './snapshot.ts';
import { parseSnapshot } from './wire.ts';
import {
  countAdmins,
  deleteAppUser,
  ensureAppUser,
  setAppUserRevoked,
  setAppUserRole,
} from './roles.ts';
import { isEmptyStoreError, StaleRevisionError, StateStore } from './store.ts';
import { applyBoardOps, createBoard } from './timelinesOps.ts';
import { readBoardPayload, readChanges } from './timelines.ts';
import { listVersions, readVersion } from './timelinesVersions.ts';
import { restoreBoardVersion } from './timelinesRestore.ts';
import { seedState } from '../src/state/seed';
import type { AppState } from '../src/domain/types.ts';

/**
 * A real Postgres. Deliberately NOT `DATABASE_URL`: that name would also
 * repoint the dev server the e2e suite starts, and this database is a throwaway
 * that every test here rewrites from the top.
 */
const DATABASE_URL = process.env.TEST_DATABASE_URL?.trim() ?? '';
/** `host:port/v1` of a wsproxy. Empty => talk to Neon the normal way. */
const WS_PROXY = process.env.TEST_DATABASE_WS_PROXY?.trim() ?? '';
/**
 * A race that only sometimes loses is still a data-loss bug, so repeat it.
 * Anything that is not a positive integer falls back to the default rather than
 * to zero: `TEST_CONCURRENCY_ROUNDS=-1` would otherwise skip the loop body and
 * leave the test passing having asserted nothing.
 */
const REQUESTED_ROUNDS = Math.trunc(Number(process.env.TEST_CONCURRENCY_ROUNDS));
const ROUNDS = REQUESTED_ROUNDS > 0 ? REQUESTED_ROUNDS : 20;

if (DATABASE_URL && WS_PROXY) {
  // Plaintext WebSocket to a proxy on the runner, which dials Postgres on the
  // container network. `pipelineConnect` has to go: it pipelines the password
  // with the startup packet, which only works under cleartext auth, and the
  // postgres image defaults to scram-sha-256.
  neonConfig.wsProxy = (host, port) => `${WS_PROXY}?address=${host}:${port}`;
  neonConfig.useSecureWebSocket = false;
  neonConfig.pipelineConnect = false;
}

const SKIP_NOTE =
  'no TEST_DATABASE_URL, so NOTHING here proved that pg_advisory_xact_lock ' +
  'serialises two writers, that a forced write cannot reset the revision, ' +
  'that a refused writer is told the truth, that two cold starts against an ' +
  'unseeded database both survive, that a writer behind a held lock gives ' +
  'up rather than hanging, that an empty CONFIGURED database refuses the ' +
  'demo seed by default, or that two administrators demoting each other at ' +
  'once cannot both pass the last-admin guard, or that the Neon driver reads ' +
  'a date as text in every statement of a batch. PGlite has one connection and ' +
  'cannot overlap two transactions, so no other test in this repo covers any ' +
  'of it.';

if (!DATABASE_URL) {
  // The suite title carries this too, but a skipped describe is easy to miss in
  // a 300-test summary and a false green here is the whole thing this branch
  // exists to prevent.
  console.warn(`[concurrency] SKIPPED: ${SKIP_NOTE}`);
}

/**
 * How many of the proofs below actually ran, one counter per defect they are
 * shaped around. The tripwire at the BOTTOM of this file asserts all four, so a
 * skip in CI is a failure rather than a quiet return to proving nothing.
 * Counters rather than a re-check of TEST_DATABASE_URL: the env var being set is
 * not the same claim as the suite having executed, and it is the second one that
 * matters. Four counters rather than one, because one suite going quiet while
 * the others stayed green is precisely the failure a single counter would hide.
 */
let racesRun = 0;
let bootstrapRacesRun = 0;
let boundedWaitsProven = 0;
/**
 * Fourth counter, fourth defect: the seed refusal. Its DEFAULT -- a `databaseUrl`
 * and nothing else -- can only be exercised against a real Postgres, and this
 * file is the only place that has one. A skip here would put the demo dataset
 * back in reach of a production branch with nothing red.
 */
let seedRefusalsProven = 0;
/**
 * Fifth counter, fifth defect: the last-admin guard's `SELECT ... FOR UPDATE`.
 *
 * ADDED BECAUSE A MUTATION SURVIVED. `db/roles.test.ts` has a
 * concurrent-double-demotion case, and deleting `FOR UPDATE` from
 * `countAdminsForUpdate` did not make it fail -- because PGlite holds its
 * single connection's query queue for the duration of a transaction, so the two
 * demotions can never actually overlap there and the lock is decorative under
 * that driver. The test was passing for a reason unrelated to the thing it
 * names. This is where the claim can be falsified, and the tripwire below is
 * what stops it going quiet.
 */
let lastAdminRacesProven = 0;
/**
 * Sixth counter, sixth defect: the Neon driver reading a `date` as a Date.
 *
 * NOT A RACE, AND IN THIS FILE ANYWAY, because this is the only place the
 * deployed driver meets a real Postgres. PGlite applies its `parsers` to every
 * statement, so the whole PGlite suite passed while production read every Work
 * Order date as a Date and refused every save (2026-11-25): the pool-level
 * override reached only the first statement of a batch.
 */
let driverDatesProven = 0;

/**
 * Seventh: a time machine restore racing an ordinary ops batch on the same
 * board (RQ-0004). Both take the board row FOR UPDATE, so they must commit one
 * after the other with consecutive revs, the feed must hold both, and when the
 * restore commits last the board must equal the version exactly.
 */
let restoreRacesRun = 0;

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** A promise and the function that resolves it. */
function gate(): { open: () => void; opened: Promise<void> } {
  let open = (): void => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

/**
 * How long to wait for both writers to park on a lock before calling it a
 * no-race.
 *
 * MUST STAY WELL UNDER db/locks.ts's WRITE_LOCK_TIMEOUT_MS, and that is a
 * coupling rather than a coincidence: since writers acquired a bounded wait, the
 * barrier is holding up something that is now on a clock. Hold it too long and a
 * writer correctly returns LockUnavailableError, which this suite would report as
 * a serialisation failure -- a true statement about the wrong thing, and the
 * worst kind of red.
 *
 * THE WRITER AT RISK IS THE SECOND ONE, not the first, which is worth getting
 * right because it is the number that has to be budgeted. `lock_timeout` bounds
 * each lock WAIT, not the transaction, so writer one is exposed only to the
 * barrier hold. Writer two's single `pg_advisory_xact_lock` wait spans the
 * barrier hold PLUS the winner's entire `writeSnapshot` -- fifteen DELETEs as
 * one simple query, then fifteen unnest inserts, then COMMIT. So the budget is
 * `hold + write < WRITE_LOCK_TIMEOUT_MS`, and half the bound is what the barrier
 * gets: detection is a 15ms poll over localhost and lands inside ~100ms, and the
 * whole 20-round race above averages well under 100ms a round, so both halves
 * run at better than 10x margin. A runner slow enough to miss detection fails as
 * "the race never happened", which is at least what actually went wrong.
 */
const BLOCKED_TIMEOUT_MS = WRITE_LOCK_TIMEOUT_MS / 2;

/**
 * The bootstrap barrier is under no such constraint, so it keeps the original
 * generous window. What it parks is `bootstrap`'s UNLOCKED `has()` pre-check --
 * an autocommit read that has taken no `lock_timeout`, because the bounded wait
 * only exists inside the transaction it has not opened yet. By the time either
 * process starts its clock the barrier is already released.
 */
const BOOTSTRAP_BLOCKED_TIMEOUT_MS = 15_000;

/**
 * Hold ACCESS EXCLUSIVE on one table in a session of its own.
 *
 * On `meta` -- which is what every race below uses -- writers starting after it
 * cannot get past `lockRevision`'s read. ACCESS EXCLUSIVE conflicts with
 * everything, including the ACCESS SHARE a `SELECT ... FOR UPDATE` needs, and it
 * conflicts with it even when `meta` is EMPTY, which is what makes the same
 * barrier work for the no-rows case where there is no row lock to queue on.
 *
 * It deliberately does NOT take the advisory lock. With the fix in place the
 * first writer takes that lock and then blocks here, and the second blocks on
 * the advisory lock behind it; without the fix both block here. Either way both
 * are provably inside a transaction before the race starts.
 *
 * The table is a parameter for ONE test -- the one that has to stall a write
 * AFTER the lock has been granted and the revision compared, which needs a table
 * `lockRevision` never reads. It is a table name, so it is interpolated; both
 * callers pass a literal.
 *
 * Takes a `PgDatabase` rather than a `StateStore` so the bootstrap suite can use
 * it too: there, the point is to catch two processes BEFORE either has a store
 * to hand, and opening one to get at `.db` would seed the very database whose
 * seeding is under test.
 */
async function blockTable(
  db: PgDatabase,
  table: 'meta' | 'estimate' = 'meta',
): Promise<{ release: () => Promise<void> }> {
  const proceed = gate();
  const held = gate();
  const holding = db.transact(async (tx) => {
    // Nothing should be holding this table when the barrier runs -- every test
    // here awaits its own writes. `lock_timeout` is so that the day something
    // does (a leaked transaction, a re-run against a database someone else is
    // using) this reports a named error instead of hanging until the vitest
    // timeout.
    await tx.query("SET LOCAL lock_timeout = '10s'");
    await tx.query(`LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`);
    held.open();
    await proceed.opened;
  });
  // Race against `holding` so a failure to take the lock rejects here instead of
  // hanging the test for its whole timeout.
  await Promise.race([held.opened, holding]);
  return {
    async release(): Promise<void> {
      proceed.open();
      await holding;
    },
  };
}

/** The two locks a write race can queue on: the advisory key, and the `meta` row. */
const WRITE_RACE_LOCKS = "locktype = 'advisory' OR relation = 'meta'::regclass";

/**
 * `meta` ONLY, for the bootstrap race, and the narrowing is load-bearing rather
 * than tidy.
 *
 * What has to be true before that barrier lifts is that BOTH processes have
 * parked on their `has()` read -- that is the entire race. Counting advisory
 * waiters too would let a process still queueing on MIGRATION_LOCK stand in for
 * one that has parked: the barrier would lift early, the process that HAD parked
 * would seed and commit, and the late one would then find a seeded store and
 * correctly skip. Both succeed, with or without the fix. A test that passes
 * either way is the one outcome this file exists to make impossible.
 */
const BOOTSTRAP_RACE_LOCKS = "relation = 'meta'::regclass";

/**
 * Wait until `n` distinct backends are parked on a lock they cannot have.
 *
 * The evidence, straight from the server, that the writers genuinely overlapped.
 * A timeout means they did not, and every assertion after it would have been
 * measuring nothing.
 *
 * NARROWED TO THIS DATABASE and to the locks the race in question uses, rather
 * than counting every ungranted lock in the cluster. `pg_locks` is cluster-wide
 * and an advisory key is per-database, so without the `database` predicate an
 * advisory waiter in the shared throwaway would be counted while polling the
 * bootstrap race's own database. Unfiltered by locktype, an autovacuum worker
 * queued behind the barrier's ACCESS EXCLUSIVE would count as a writer, and the
 * barrier could release with only one writer actually parked.
 * That cannot turn the assertions green, but it would quietly weaken the one
 * thing this function exists to establish.
 *
 * POLL THROUGH A CONNECTION TO THE DATABASE UNDER TEST. `pg_locks` is
 * cluster-wide, but `'meta'::regclass` resolves in the CURRENT database -- so
 * asking the shared store about a barrier held in the bootstrap race's own
 * database would filter the very rows it is looking for.
 *
 * `locks` is interpolated rather than bound because it is a predicate, not a
 * value, and both callers pass one of the two module constants below.
 */
async function waitForBlockedBackends(
  db: PgDatabase,
  n: number,
  budgetMs: number = BLOCKED_TIMEOUT_MS,
  locks: string = WRITE_RACE_LOCKS,
): Promise<void> {
  const deadline = Date.now() + budgetMs;
  let seen = 0;
  while (Date.now() < deadline) {
    const rows = await db.query<{ waiting: number }>(
      `SELECT count(DISTINCT pid)::int AS waiting
         FROM pg_locks
        WHERE NOT granted
          AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
          AND (${locks})`,
    );
    seen = rows[0]?.waiting ?? 0;
    if (seen >= n) return;
    await delay(15);
  }
  throw new Error(`only ${seen} of ${n} backends ever blocked: the race never happened`);
}

/**
 * Hold the WRITE lock in a session of its own and never let go until told.
 *
 * The barrier above stops a writer READING; this one stops it LOCKING, which is
 * the state a stalled writer leaves everyone else in. Nothing here releases it
 * on a timer, deliberately: the writer under test has to be the thing that
 * gives up, or the test is measuring the harness.
 */
async function holdWriteLock(db: PgDatabase): Promise<{ release: () => Promise<void> }> {
  const proceed = gate();
  const held = gate();
  const holding = db.transact(async (tx) => {
    // The holder gets its own bound for the same reason blockMeta has one: if
    // something unexpected already owns this key, say so instead of hanging.
    await tx.query("SET LOCAL lock_timeout = '10s'");
    await tx.query('SELECT pg_advisory_xact_lock($1)', [WRITE_LOCK]);
    held.open();
    await proceed.opened;
  });
  await Promise.race([held.opened, holding]);
  return {
    async release(): Promise<void> {
      proceed.open();
      await holding;
    },
  };
}

/**
 * REFUSE ANYTHING BUT A THROWAWAY. Every test in this file rewrites the whole
 * snapshot, one of them empties `meta` and one CREATEs and DROPs a database on
 * the same server, and TEST_DATABASE_URL is a string a developer pastes -- while the
 * URL of the real store is a thing they have to hand. So the target is checked, not assumed: it must be the committed seed,
 * whose project ids are the slugs `scripts/gen-seed.mjs` mints (`npm run
 * gen:check` and db/seed.test.ts keep that list honest). The live dataset's ids
 * are nanoids and it holds a different number of projects, so it cannot match by
 * accident.
 *
 * The same guard e2e/fixtures.ts applies for the same reason -- see the header of
 * playwright.config.ts on how little it takes to point a destructive suite at
 * production.
 */
async function assertThrowawayTarget(store: StateStore): Promise<void> {
  const ids = (await store.read()).data.projects.map((project) => project.id);
  expect(ids, 'refusing to run: TEST_DATABASE_URL is not the committed seed').toEqual(
    seedState().projects.map((project) => project.id),
  );
}

/**
 * `StateStore.open` against a real Postgres, ALLOWED TO SEED IT.
 *
 * The one place in the repo that passes `autoSeed: true` with a `databaseUrl`,
 * and it has to: `shouldAutoSeed` in db/store.ts refuses to fill an empty
 * CONFIGURED database from db/seed.sql, because a production Neon branch that
 * happens to be empty must not quietly acquire the eight-project demo dataset.
 * Every store here needs the opposite -- the CI container starts empty and the
 * bootstrap race needs the seed to be what the two openers collide over -- so
 * the exemption is stated once, in a function whose name says what it does.
 *
 * IT IS NOT A BACK DOOR. It is an argument in this file, so nothing ambient can
 * turn it on: no env var, no `VERCEL_ENV`, no deployment setting. server/state.ts
 * is the production caller and passes nothing, which is the entire audit. And
 * `assertThrowawayTarget` below still refuses any target that is not the
 * committed seed before a single destructive statement runs.
 */
const openSeedable = (databaseUrl: string): Promise<StateStore> =>
  StateStore.open({ databaseUrl, autoSeed: true, log: () => {} });

/** The two writers, named so the store can be asked whose snapshot survived. */
const TAGS = ['writer-one', 'writer-two'] as const;

/** The same snapshot, signed by one writer. `updatedAt` is free text. */
const tagged = (data: AppState, tag: string): AppState => ({
  ...data,
  meta: { ...data.meta, updatedAt: tag },
});

interface RaceOutcome {
  committed: Array<{ tag: string; revision: number }>;
  refused: Array<{ tag: string; error: unknown }>;
}

/**
 * Run both writers into the same barrier and report what each one got.
 * `expected[i]` is writer i's `If-Match`; undefined is a forced write.
 *
 * CONNECTION BUDGET: four at once -- the barrier's transaction, the two writers,
 * and the poll below -- against the driver's default pool of ten. They all come
 * from the same pool, so if `TAGS` ever grew past eight the poll would starve
 * and this would report that the writers never blocked while they were in fact
 * blocked. Two writers is what the race needs; grow the pool before the cast.
 */
async function race(
  store: StateStore,
  data: AppState,
  expected: readonly [number | undefined, number | undefined],
): Promise<RaceOutcome> {
  racesRun += 1;
  const barrier = await blockTable(store.db);
  // allSettled attaches its handlers now, so neither write can become an
  // unhandled rejection while we wait for the backends to block.
  const settled = Promise.allSettled(
    TAGS.map((tag, i) => store.write(tagged(data, tag), expected[i])),
  );

  let neverBlocked: unknown;
  try {
    await waitForBlockedBackends(store.db, TAGS.length);
  } catch (e) {
    neverBlocked = e;
  }
  await barrier.release();
  const results = await settled;
  if (neverBlocked) throw neverBlocked;

  const outcome: RaceOutcome = { committed: [], refused: [] };
  results.forEach((result, i) => {
    const tag = TAGS[i]!;
    if (result.status === 'fulfilled') outcome.committed.push({ tag, revision: result.value });
    else outcome.refused.push({ tag, error: result.reason });
  });
  return outcome;
}

/**
 * Open `n` pooled connections at once and give them back, so the first `race`
 * finds its four already open.
 *
 * WHY, MEASURED. `waitForBlockedBackends` has BLOCKED_TIMEOUT_MS (1.5s) for both
 * writers to show up in `pg_locks`, and a writer shows up the instant it calls
 * `pg_advisory_xact_lock`. Before that it needs a connection. `beforeAll` leaves
 * the pool holding one, so round 1 used to open three more inside the budget:
 * the barrier's, two writers' and the poll's. That cost nothing while this file
 * ran late in one long CI job. In a job of its own, on a runner that booted a
 * minute earlier, round 1 took about 1.45s (CI run 51080577559): attempt 1
 * failed with "only 0 of 2 backends ever blocked", and attempt 2 passed in
 * 2994ms against 1585ms for all 20 rounds in the old job.
 *
 * NOT A WARM-UP RACE. A discarded `race` would bump `racesRun`, and the tripwire
 * at the bottom would then pass even if every real round were skipped. This
 * opens connections and touches no lock and no counter.
 *
 * DISTINCT CONNECTIONS, NOT FOUR QUERIES IN A ROW. Each transaction holds its
 * connection until all `n` have arrived. Sequential queries would reuse one
 * connection and warm nothing. `n` stays below the pool's ten, or this waits
 * forever.
 */
async function warmPool(db: PgDatabase, n: number): Promise<void> {
  let arrived = 0;
  let allArrived!: () => void;
  const everyoneIn = new Promise<void>((resolve) => {
    allArrived = resolve;
  });
  await Promise.all(
    Array.from({ length: n }, () =>
      db.transact(async (tx) => {
        await tx.query('SELECT 1');
        arrived += 1;
        if (arrived === n) allArrived();
        await everyoneIn;
      }),
    ),
  );
}

const SUITE = DATABASE_URL
  ? 'two writers against a real Postgres'
  : `two writers against a real Postgres -- SKIPPED: ${SKIP_NOTE}`;

describe.skipIf(!DATABASE_URL)(SUITE, () => {
  let store: StateStore;

  beforeAll(async () => {
    store = await openSeedable(DATABASE_URL);
    await assertThrowawayTarget(store);
    // `race`'s connection budget (four), opened before round 1 starts its clock.
    await warmPool(store.db, 4);
  }, 60_000);

  afterAll(async () => {
    // Optional-chained: if beforeAll threw (unreachable database, a store that
    // failed the seed check) there is no store, and an unguarded call would
    // stack a TypeError on top of the failure that actually matters.
    await store?.close();
  });

  it(
    `refuses the loser and tells it the truth, ${ROUNDS} rounds running`,
    async () => {
      for (let round = 1; round <= ROUNDS; round += 1) {
        const before = await store.read();
        const { committed, refused } = await race(store, before.data, [
          before.revision,
          before.revision,
        ]);

        // `round` rides along in the assertion so a failure names the attempt it
        // happened on: a lock that holds 19 times out of 20 is still broken.
        expect({ round, committed: committed.length, refused: refused.length }).toEqual({
          round,
          committed: 1,
          refused: 1,
        });

        const winner = committed[0]!;
        const loser = refused[0]!;
        expect(winner.revision).toBe(before.revision + 1);

        // Exactly one write landed, and the store holds the winner's copy.
        const after = await store.read();
        expect(after.revision).toBe(before.revision + 1);
        expect(after.data.meta.updatedAt).toBe(winner.tag);

        expect(loser.error).toBeInstanceOf(StaleRevisionError);
        const stale = loser.error as StaleRevisionError;
        expect(stale.expected).toBe(before.revision);
        // THE ASSERTION THE BROKEN LOCK FAILS. `FOR UPDATE` alone refuses this
        // writer too, but reports 0 -- the row it was waiting on was deleted out
        // from under it. db/api.ts sends this number as the 409's `revision`.
        expect(stale.actual).toBe(after.revision);
      }
    },
    Math.max(120_000, ROUNDS * 6_000),
  );

  it('serialises two writers when there is no meta row to lock at all', async () => {
    // The case `FOR UPDATE` cannot cover even in principle: an empty `meta`
    // locks nothing, so both writers sail past it, both read revision 0, both
    // pass an `If-Match: 0` comparison and both try to write revision 1. This
    // is the shape of the FIRST write to a fresh store -- the bootstrap path
    // sends exactly this -- so it is the least exotic race in the file.
    const { data } = await store.read();
    await store.db.query('DELETE FROM meta');
    expect(await store.revision()).toBe(0);

    const { committed, refused } = await race(store, data, [0, 0]);

    expect(committed).toHaveLength(1);
    expect(refused).toHaveLength(1);
    expect(committed[0]!.revision).toBe(1);
    // Not merely "an error". The advisory lock turns this into the ordinary
    // 409 a client knows how to recover from. Without it the loser collides on
    // `meta`'s primary key and the client gets a 500 -- or, if the winner
    // committed first, no error at all and a silently erased snapshot.
    expect(refused[0]!.error).toBeInstanceOf(StaleRevisionError);
    expect((refused[0]!.error as StaleRevisionError).actual).toBe(1);

    const after = await store.read();
    expect(after.revision).toBe(1);
    expect(after.data.meta.updatedAt).toBe(committed[0]!.tag);
  }, 60_000);

  it('will not let a writer with no expected revision clobber a committed write', async () => {
    // A forced write means "I have no If-Match", never "reset the counter". It
    // must still read the current revision UNDER THE LOCK and add one. Without
    // the advisory lock the second one reads the deleted row as 0 and writes
    // revision 1 over revision N+1: the first writer's work is gone, the
    // counter has gone backwards, and both requests were answered 200.
    //
    // BOTH are forced, rather than one conditional and one not, because which
    // of two raced writers reaches the lock first is not deterministic -- an
    // asymmetric setup would assert on a coin flip. Whichever gets there
    // first is the "concurrent committed write" the other must not erase.
    const before = await store.read();
    const { committed, refused } = await race(store, before.data, [undefined, undefined]);

    expect(refused).toHaveLength(0);
    expect(committed.map((c) => c.revision).sort((a, b) => a - b)).toEqual([
      before.revision + 1,
      before.revision + 2,
    ]);

    const after = await store.read();
    expect(after.revision).toBe(before.revision + 2);
    // The snapshot the store holds must belong to the writer that reported the
    // last revision. If those two disagree, a write was lost under a 200.
    const last = committed.find((c) => c.revision === before.revision + 2)!;
    expect(after.data.meta.updatedAt).toBe(last.tag);
  }, 60_000);

  it('hands the loser a revision it can immediately write from', async () => {
    // Why `actual` being right MATTERS, rather than just being tidy: db/api.ts
    // puts it in the 409 body and the client adopts it as its new base. If the
    // number is wrong the client's next PUT is refused too and the tab is
    // wedged. So the test is not "the number looks plausible", it is "the
    // client gets unstuck with it".
    const before = await store.read();
    const { committed, refused } = await race(store, before.data, [
      before.revision,
      before.revision,
    ]);
    expect(committed).toHaveLength(1);
    expect(refused[0]?.error).toBeInstanceOf(StaleRevisionError);

    const adopted = (refused[0]!.error as StaleRevisionError).actual;
    const resync = await store.read();
    expect(adopted).toBe(resync.revision);

    // The retry the client would make, with the revision the 409 gave it.
    await expect(store.write(tagged(resync.data, 'retry'), adopted)).resolves.toBe(adopted + 1);
    expect((await store.read()).data.meta.updatedAt).toBe('retry');
  }, 60_000);

  it('gives up on a lock it cannot have, rather than queueing behind it forever', async () => {
    // THE SECOND DEFECT. `pg_advisory_xact_lock` waits with no deadline, so one
    // writer stalled mid-transaction -- a hung WebSocket to Neon, a paused
    // runtime, a laptop that slept with a request open -- queued every other
    // writer behind it. Each of those is holding a pooled connection while it
    // waits, so the queue eats the pool and then the route stops answering at
    // all. One request failing with a retryable 503 is strictly better than all
    // of them hanging.
    //
    // This also settles a question the Postgres manual leaves to inference:
    // `lock_timeout` is documented for "a table, index, row, or other database
    // object" and never names advisory locks. They go through the same
    // heavyweight lock manager, so it applies -- and that sentence is now a test
    // rather than a claim. If it ever stops being true, this is what says so,
    // and db/locks.ts records the retry-loop fallback.
    const before = await store.read();
    const holder = await holdWriteLock(store.db);

    const startedAt = Date.now();
    const outcome = await store.write(tagged(before.data, 'blocked'), before.revision).then(
      (revision) => ({ kind: 'committed' as const, revision }),
      (error: unknown) => ({ kind: 'refused' as const, error }),
    );
    const waited = Date.now() - startedAt;

    // Asked BEFORE the lock is released, because "reads keep working while a
    // writer is parked" is half of why failing the write is acceptable at all.
    const revisionWhileBlocked = await store.revision();
    await holder.release();

    expect(outcome).toMatchObject({ kind: 'refused' });
    const error = (outcome as { error: unknown }).error;
    // NOT StaleRevisionError, and this is the load-bearing half of the
    // assertion. db/api.ts answers that one 409, and `saveToServer` in
    // src/state/persistence.ts answers a 409 by REPLACING the local snapshot
    // with the server's -- so folding this condition into that one would throw
    // away the edit nobody has saved yet. It has to arrive as its own type.
    expect(error).toBeInstanceOf(LockUnavailableError);
    expect(error).not.toBeInstanceOf(StaleRevisionError);
    // The advisory key IS named in this one: the wait really was for WRITE_LOCK,
    // and the pair of assertions -- named here, undefined in the mid-write test
    // below -- is what stops the field becoming decorative.
    expect((error as LockUnavailableError).lock).toBe(WRITE_LOCK);

    // BOUNDED. Without the timeout this promise never settles at all, so the
    // failure is not this assertion going red -- it is the test dying on its own
    // clock, with the write still parked in the server. The ceiling is generous
    // because a loaded runner is allowed to be slow; it just is not allowed to
    // be infinite.
    expect(waited).toBeLessThan(WRITE_LOCK_TIMEOUT_MS + 20_000);
    // And it genuinely WAITED its turn, rather than being handed an instant no.
    // This is what would catch a "fix" that swapped in a bare
    // `pg_try_advisory_xact_lock`: that bounds the wait by removing it, which
    // also removes the FIFO queueing every other test in this file depends on.
    // A little slack for clock granularity -- Postgres times its own interval and
    // ours starts earlier, so the measurement can only be longer, but not by a
    // margin worth arguing about.
    expect(waited).toBeGreaterThan(WRITE_LOCK_TIMEOUT_MS - 100);

    // Nothing moved, and the store is not wedged: it takes the same write once
    // the holder lets go.
    expect(revisionWhileBlocked).toBe(before.revision);
    expect(await store.revision()).toBe(before.revision);
    await expect(
      store.write(tagged(before.data, 'after-the-stall'), before.revision),
    ).resolves.toBe(before.revision + 1);
    expect((await store.read()).data.meta.updatedAt).toBe('after-the-stall');

    boundedWaitsProven += 1;
  }, 60_000);

  it('says the same thing when the stall happens AFTER the lock was granted', async () => {
    // The wart the two fixes above left behind. `lock_timeout` is set for the
    // TRANSACTION, so it is still in force over `writeSnapshot`'s fifteen
    // DELETEs -- long after the advisory lock was granted and the revision
    // compared. A concurrent migration's ACCESS EXCLUSIVE on one of those tables
    // aborts a DELETE with the same 55P03, from OUTSIDE any advisory-lock
    // wrapper, and db/api.ts would have answered 400: "your snapshot violates
    // the schema", about data that is perfectly fine.
    //
    // `estimate` is the barrier's target rather than `meta` precisely because
    // `lockRevision` never reads it: the writer sails through the lock and the
    // comparison, and only then hits the wall. Nothing else in this file
    // exercises that window.
    const before = await store.read();
    const barrier = await blockTable(store.db, 'estimate');

    const startedAt = Date.now();
    const error = await store.write(tagged(before.data, 'stalled-mid-write'), before.revision).then(
      () => undefined,
      (e: unknown) => e,
    );
    const waited = Date.now() - startedAt;
    await barrier.release();

    expect(error).toBeInstanceOf(LockUnavailableError);
    expect(waited).toBeLessThan(WRITE_LOCK_TIMEOUT_MS + 20_000);

    // NO ADVISORY KEY, because the wait was not for one -- the writer already
    // held WRITE_LOCK when it stalled on a table. Naming a key here would put a
    // wrong number in the 503 body.
    expect((error as LockUnavailableError).lock).toBeUndefined();
    // And the driver's own error is KEPT. It is the only place the real SQLSTATE
    // and the real relation name survive; the hand-written message above cannot
    // know either, and an operator reading a 503 at 3am needs "which table".
    const cause = (error as LockUnavailableError).cause;
    expect(cause, 'the driver error must survive as `cause`').toBeInstanceOf(Error);
    expect((cause as { code?: string }).code).toBe('55P03');

    // Rolled back whole: the DELETEs that DID succeed before the stall are gone
    // with the transaction, so the snapshot is the one that was there before.
    const after = await store.read();
    expect(after.revision).toBe(before.revision);
    expect(after.data).toEqual(before.data);

    boundedWaitsProven += 1;
  }, 60_000);

  it('holds on plain overlapping traffic, with no barrier to force the race', async () => {
    // The barrier proves the lock works when the race is forced. This is the
    // same race left to chance, which is what production traffic looks like:
    // nothing here asserts that the writers overlapped, only that the
    // invariant never breaks whether they did or not.
    for (let round = 1; round <= 10; round += 1) {
      const before = await store.read();
      const results = await Promise.allSettled(
        TAGS.map((tag) => store.write(tagged(before.data, tag), before.revision)),
      );

      const committed = results.filter((r) => r.status === 'fulfilled');
      expect({ round, committed: committed.length }).toEqual({ round, committed: 1 });

      const after = await store.read();
      expect(after.revision).toBe(before.revision + 1);
      for (const result of results) {
        if (result.status !== 'rejected') continue;
        expect(result.reason).toBeInstanceOf(StaleRevisionError);
        expect((result.reason as StaleRevisionError).actual).toBe(after.revision);
      }
    }
  }, 120_000);
});

// ---------------------------------------------------------------------------
// Bootstrap: two cold starts against a database nobody has seeded
// ---------------------------------------------------------------------------

const BOOTSTRAP_SUITE = DATABASE_URL
  ? 'cold starts against a freshly-migrated empty database'
  : `cold starts against a freshly-migrated empty database -- SKIPPED: ${SKIP_NOTE}`;

describe.skipIf(!DATABASE_URL)(BOOTSTRAP_SUITE, () => {
  /**
   * A store on the SHARED throwaway. Two jobs: it is what proves the target is a
   * throwaway before anything CREATEs or DROPs on that server, and it is the
   * connection those statements go out on -- `CREATE DATABASE` cannot run inside
   * a transaction, and it cannot run from a connection to the database being
   * created either.
   */
  let admin: StateStore;
  /** A connection to the race database: holds the barrier, and is what pg_locks is read through. */
  let observer: PgDatabase | undefined;
  let raceName = '';
  let raceUrl = '';

  beforeAll(async () => {
    admin = await openSeedable(DATABASE_URL);
    await assertThrowawayTarget(admin);

    // A name nothing else can own. Asserted rather than trusted, because it is
    // about to be interpolated into DDL that no driver will parameterise for us:
    // `CREATE DATABASE` takes an identifier, not a bind parameter.
    raceName = `ufrm_bootstrap_race_${Date.now().toString(36)}_${Math.floor(
      Math.random() * 1e9,
    ).toString(36)}`;
    expect(raceName).toMatch(/^[a-z0-9_]{1,63}$/);

    const url = new URL(DATABASE_URL);
    url.pathname = `/${raceName}`;
    raceUrl = url.href;

    await admin.db.script(`CREATE DATABASE ${raceName}`);
  }, 60_000);

  afterAll(async () => {
    // Order matters and both halves are guarded: `DROP DATABASE` fails while
    // anything is still connected, and if beforeAll threw there may be no
    // `admin` to drop it with. WITH (FORCE) is the backstop for a connection a
    // failing test left behind -- without it one red test leaves a database on
    // the server for every re-run after it.
    await observer?.close();
    if (raceName) await admin?.db.script(`DROP DATABASE IF EXISTS ${raceName} WITH (FORCE)`);
    await admin?.close();
  }, 60_000);

  it('refuses to seed a CONFIGURED database, and leaves it empty', async () => {
    // THE PRODUCTION SHAPE, and it is declared before the race below on purpose:
    // it runs against the same freshly-migrated empty database and its whole
    // assertion is that it leaves it that way, so the race's own
    // `hasSnapshot === false` precondition is a second, independent check that
    // this test did not seed. Reverse the order and both tests get weaker.
    //
    // WHY IT NEEDS A REAL POSTGRES AT ALL. The refusal itself is provable on
    // PGlite -- db/store.test.ts does it via `autoSeed: false` -- but only here
    // is the DEFAULT exercised: a `databaseUrl` and nothing else, through the
    // real Neon driver, which is exactly what server/state.ts passes in
    // production. A test of the rule is not a test of the wiring; the whole
    // reason `openSeedable` exists above is that every other store in this file
    // had to opt OUT of this behaviour to keep working.
    const migrated = await openDb({ databaseUrl: raceUrl });
    await migrated.close();

    const probe = await connect({ databaseUrl: raceUrl });
    try {
      expect(await hasSnapshot(probe)).toBe(false);

      // Two of them, because two concurrent cold starts is the situation
      // `bootstrap`'s lock was added for and the refusal has to be the answer
      // BOTH of them get. A rule that refuses one opener and seeds the other
      // would leave a real database holding demo rows just as surely.
      const results = await Promise.allSettled([
        StateStore.open({ databaseUrl: raceUrl, log: () => {} }),
        StateStore.open({ databaseUrl: raceUrl, log: () => {} }),
      ]);

      const stores = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
      try {
        expect(
          stores,
          'neither open() may return a store for an empty configured database',
        ).toEqual([]);
        for (const result of results) {
          expect(result.status).toBe('rejected');
          if (result.status !== 'rejected') continue;
          expect(isEmptyStoreError(result.reason)).toBe(true);
          // ACTIONABLE. The refusal's entire job beyond refusing is to name the
          // one command that fixes it; a bare "empty store" would be true and
          // useless.
          expect((result.reason as Error).message).toContain('Neon point-in-time restore');
          // AND IT SAYS NOTHING ELSE. `raceUrl` carries the host, the role and
          // the password of the test server, and this message is rendered into a
          // page body by src/components/Boot.tsx. Asserted against the URL's own
          // parts rather than a fixed string, so it stays a real check wherever
          // this file is pointed.
          //
          // GUARDED, BECAUSE `'abc'.includes('')` IS TRUE. `url.username` and
          // `url.password` are `''` for a TEST_DATABASE_URL with trust auth or
          // no role in it, and an unguarded `not.toContain('')` fails
          // unconditionally -- a red build about a leak that cannot happen,
          // whose cause is invisible in the diff of the file under test. Only
          // `hostname` is always present.
          const url = new URL(raceUrl);
          const message = (result.reason as Error).message;
          expect(message).not.toContain(url.hostname);
          if (url.username) expect(message).not.toContain(url.username);
          if (url.password) expect(message).not.toContain(url.password);
          expect(message).not.toContain(raceName);
        }
      } finally {
        await Promise.all(stores.map((store) => store.close()));
      }

      // STILL EMPTY. The assertion the refusal exists for: not "open() threw",
      // which a broken connection would also produce, but "nothing was written".
      expect(await hasSnapshot(probe)).toBe(false);
      const [row] = await probe.query<{ count: number }>('SELECT count(*)::int AS count FROM meta');
      expect(row?.count).toBe(0);

      seedRefusalsProven += 1;
    } finally {
      await probe.close();
    }
  }, 120_000);

  it('both return a usable store, and the database is seeded exactly once', async () => {
    // FRESHLY MIGRATED AND EMPTY, which is precisely what `openDb` leaves behind:
    // it connects, checks the float contract and applies every migration, and it
    // does NOT seed. Seeding is `StateStore.bootstrap`'s job and it is the thing
    // under test, so it must not have happened yet.
    const migrated = await openDb({ databaseUrl: raceUrl });
    await migrated.close();

    observer = await connect({ databaseUrl: raceUrl });
    expect(await hasSnapshot(observer)).toBe(false);

    // ACCESS EXCLUSIVE on `meta` -- which conflicts even though `meta` is EMPTY,
    // and that is the property the whole setup rests on. Both bootstraps need
    // ACCESS SHARE for their `has()` read, so both park here, and NEITHER can
    // observe the other's seed. That is the race: two processes each correctly
    // concluding the store is empty.
    const barrier = await blockTable(observer);
    // allSettled attaches its handlers before the await below, so a rejecting
    // open() cannot surface as an unhandled rejection while we poll.
    const settled = Promise.allSettled([openSeedable(raceUrl), openSeedable(raceUrl)]);

    let neverBlocked: unknown;
    try {
      await waitForBlockedBackends(observer, 2, BOOTSTRAP_BLOCKED_TIMEOUT_MS, BOOTSTRAP_RACE_LOCKS);
    } catch (e) {
      neverBlocked = e;
    }
    await barrier.release();
    const results = await settled;
    if (neverBlocked) throw neverBlocked;

    bootstrapRacesRun += 1;

    const stores = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    try {
      // THE ASSERTION THE MISSING LOCK FAILS, and the only one that can. Note
      // what it is NOT: it is not "the database ended up seeded once" and it is
      // not "meta holds one row" -- the WINNER leaves both of those true either
      // way, which is exactly how this defect stayed invisible. Without the fix
      // the LOSER runs db/seed.sql as well, collides on `meta`'s primary key,
      // and `StateStore.open` closes the pool and rethrows: a server that does
      // not start. So the assertion is about what the two calls RETURNED.
      //
      // Mapped to messages rather than compared as errors, so a failure prints
      // the duplicate-key text instead of `[ [Error] ]`.
      const failures = results.flatMap((r) =>
        r.status === 'rejected'
          ? [r.reason instanceof Error ? r.reason.message : String(r.reason)]
          : [],
      );
      expect(failures, 'both cold starts must return a usable store').toEqual([]);
      expect(stores).toHaveLength(2);

      // Seeded ONCE, and both stores agree on it. Revision 0 is db/seed.sql's
      // own value: a second seed layered on top could only have got there by
      // going through `write()`, which would read 1.
      for (const store of stores) {
        expect(await store.has()).toBe(true);
        expect(await store.revision()).toBe(0);
        expect((await store.read()).data.projects.map((p) => p.id)).toEqual(
          seedState().projects.map((p) => p.id),
        );
      }

      const [row] = await observer.query<{ count: number }>(
        'SELECT count(*)::int AS count FROM meta',
      );
      expect(row?.count).toBe(1);
    } finally {
      // Whatever happened above, close what opened: a leaked pool is a
      // connection still on the race database, and afterAll cannot drop it.
      await Promise.all(stores.map((store) => store.close()));
    }
  }, 180_000);

  it('a second start finds the snapshot and leaves it alone', async () => {
    // The other side of the double-check: having lost the race is the same
    // situation as having started late, and the store must be handed back
    // untouched either way. Runs after the test above, on the database it
    // seeded, so `has()` is true before this even begins.
    const edited = await openSeedable(raceUrl);
    try {
      const before = await edited.read();
      const revision = await edited.write(
        tagged(before.data, 'edited-after-bootstrap'),
        before.revision,
      );

      const reopened = await openSeedable(raceUrl);
      try {
        // A re-seed here would reset `updatedAt` to the seed's value and would
        // have had to delete the `meta` row to do it.
        expect(await reopened.revision()).toBe(revision);
        expect((await reopened.read()).data.meta.updatedAt).toBe('edited-after-bootstrap');
      } finally {
        await reopened.close();
      }
    } finally {
      await edited.close();
    }
  }, 120_000);
});

// ---------------------------------------------------------------------------
// THE LAST-ADMIN GUARD, AGAINST A DATABASE THAT CAN ACTUALLY OVERLAP TWO
// TRANSACTIONS.
//
// WHY THIS IS NOT IN db/roles.test.ts. It is -- and it passes there for the
// wrong reason. PGlite has one connection and `pg.transaction()` holds its
// query queue for the duration, so two `setAppUserRole` calls issued together
// run one after the other whether or not the guard locks anything. Measured:
// deleting `FOR UPDATE` from `countAdminsForUpdate` leaves that test green.
// A guard whose proof passes with the guard removed is not a proof.
//
// WHAT GOES WRONG WITHOUT IT, precisely. Two administrators, each demoting the
// other, under READ COMMITTED. Both transactions read `count(*) = 2` from a
// snapshot taken before either wrote, both conclude a second admin remains,
// both commit, and the deployment ends with ZERO administrators and no way
// back except a SQL console. `SELECT sub FROM app_user WHERE role = 'admin'
// AND revoked_at IS NULL FOR UPDATE` takes row locks, so the second
// transaction blocks until the first commits and then re-reads a count of one.
//
// `count(*)` CANNOT BE LOCKED -- Postgres refuses `FOR UPDATE` with an
// aggregate -- which is why db/roles.ts selects the rows and counts them in
// JavaScript. That looks like a worse query and is the only correct one.
// ---------------------------------------------------------------------------

const LAST_ADMIN_SUITE = DATABASE_URL
  ? 'two administrators demoting each other'
  : `two administrators demoting each other -- SKIPPED: ${SKIP_NOTE}`;

describe.skipIf(!DATABASE_URL)(LAST_ADMIN_SUITE, () => {
  let db: PgDatabase;

  beforeAll(async () => {
    db = await openDb({ databaseUrl: DATABASE_URL });
  }, 60_000);

  afterAll(async () => {
    await db?.close();
  });

  beforeEach(async () => {
    await db.query('DELETE FROM app_user');
  });

  /**
   * Two usable admins. The bootstrap makes only the FIRST admin of a key space
   * (db/roles.ts `ensureAppUser`), so the second is promoted by the first.
   */
  async function twoAdmins(): Promise<void> {
    await ensureAppUser(db, 'auth0|one', null, { bootstrapSub: 'auth0|one' });
    await ensureAppUser(db, 'auth0|two', null, { bootstrapSub: null });
    const promoted = await setAppUserRole(db, 'auth0|two', 'admin', 'auth0|one');
    expect(promoted.ok, 'setup: second admin').toBe(true);
  }

  it(`lets exactly one of two mutual demotions through, ${ROUNDS} rounds running`, async () => {
    for (let round = 1; round <= ROUNDS; round += 1) {
      await db.query('DELETE FROM app_user');
      await twoAdmins();
      expect(await countAdmins(db), `round ${round} setup`).toBe(2);

      // Issued together, deliberately unawaited until both are in flight, so
      // the two transactions overlap on a driver that can overlap them.
      const [a, b] = await Promise.all([
        setAppUserRole(db, 'auth0|one', 'viewer', 'auth0|two'),
        setAppUserRole(db, 'auth0|two', 'viewer', 'auth0|one'),
      ]);

      // `round` rides along so a failure names the attempt: a guard that
      // holds 19 times out of 20 is still broken.
      expect(
        { round, permitted: [a.ok, b.ok].filter(Boolean).length },
        'exactly one demotion must be permitted',
      ).toEqual({ round, permitted: 1 });
      expect(await countAdmins(db), `round ${round}: an administrator must remain`).toBe(1);
    }
    lastAdminRacesProven += 1;
  }, 120_000);

  it('lets exactly one of two mutual REVOCATIONS through', async () => {
    // The same race by the other door. `setAppUserRevoked` shares the guard,
    // and a fix applied to one path and not the other is the obvious
    // regression.
    await twoAdmins();

    const [a, b] = await Promise.all([
      setAppUserRevoked(db, 'auth0|one', true, 'auth0|two'),
      setAppUserRevoked(db, 'auth0|two', true, 'auth0|one'),
    ]);

    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(await countAdmins(db)).toBe(1);
    lastAdminRacesProven += 1;
  }, 60_000);

  it('lets exactly one of a demotion and a deletion through', async () => {
    // Mixed paths, because the guard lives in three functions and they must
    // agree. A delete needs no Auth0 call here: `deleteAppUser` is the row
    // half, and server/auth/admin-api.ts is what refuses to call it alone.
    await twoAdmins();

    const [a, b] = await Promise.all([
      setAppUserRole(db, 'auth0|one', 'viewer', 'auth0|two'),
      deleteAppUser(db, 'auth0|two'),
    ]);

    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(await countAdmins(db)).toBe(1);
    lastAdminRacesProven += 1;
  }, 60_000);
});

// ---------------------------------------------------------------------------
// The Neon driver reads a `date` as text, in every statement of a batch
// ---------------------------------------------------------------------------

const DRIVER_DATES_SUITE = DATABASE_URL
  ? 'Work Order dates through the Neon driver'
  : `Work Order dates through the Neon driver -- SKIPPED: ${SKIP_NOTE}`;

describe.skipIf(!DATABASE_URL)(DRIVER_DATES_SUITE, () => {
  // A DATABASE OF ITS OWN, like the bootstrap suite: the round trip below
  // rewrites every table, and the shared throwaway is being raced on by the
  // suites above in the same run.
  let admin: StateStore;
  let db: PgDatabase | undefined;
  let dbName = '';
  let dbUrl = '';

  beforeAll(async () => {
    admin = await openSeedable(DATABASE_URL);
    await assertThrowawayTarget(admin);
    dbName = `ufrm_driver_dates_${Date.now().toString(36)}_${Math.floor(
      Math.random() * 1e9,
    ).toString(36)}`;
    expect(dbName).toMatch(/^[a-z0-9_]{1,63}$/);
    const url = new URL(DATABASE_URL);
    url.pathname = `/${dbName}`;
    dbUrl = url.href;
    await admin.db.script(`CREATE DATABASE ${dbName}`);
    // openDb runs assertIsoDateOutput, which now probes a batch too: a driver
    // that regressed fails here, before either test.
    db = await openDb({ databaseUrl: dbUrl });
  }, 60_000);

  afterAll(async () => {
    await db?.close();
    if (dbName) await admin?.db.script(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin?.close();
  }, 60_000);

  it('reads a date as text in a LATER statement of a batch, not just the first', async () => {
    const [first, , third] = (await db!.batch([
      "SELECT DATE '2026-01-31' AS d",
      'SELECT 1 AS one',
      "SELECT DATE '2026-02-28' AS d",
    ])) as Array<Array<{ d?: unknown }>>;
    expect(first![0]!.d).toBe('2026-01-31');
    expect(third![0]!.d).toBe('2026-02-28');
    driverDatesProven++;
  });

  it('serves a snapshot its own write gate accepts, Work Order terms included', async () => {
    // THE INVARIANT THAT WOULD HAVE CAUGHT IT: what the server reads back, a
    // client sends back. db/wire.test.ts proves it on PGlite; only here is it
    // proved on the driver production uses.
    const seed = seedState();
    expect(
      seed.sows.some((w) => w.startDate),
      'the seed must carry a Work Order term',
    ).toBe(true);
    await db!.transact((tx) => writeSnapshot(tx, seed, 1));

    const { data } = await assembleSnapshot(db!);
    const dated = data.sows.find((w) => w.startDate != null)!;
    expect(typeof dated.startDate).toBe('string');
    const parsed = parseSnapshot(JSON.stringify(data));
    expect(parsed.ok ? [] : parsed.errors).toEqual([]);
    driverDatesProven++;
  });
});

const RESTORE_RACE_SUITE = 'a time machine restore and an ops batch on one board serialise';

describe.skipIf(!DATABASE_URL)(RESTORE_RACE_SUITE, () => {
  // A DATABASE OF ITS OWN, as the driver-dates suite does: the board tables
  // are rewritten here and the shared throwaway is raced on above.
  let admin: StateStore;
  let db: PgDatabase | undefined;
  let dbName = '';

  beforeAll(async () => {
    admin = await openSeedable(DATABASE_URL);
    await assertThrowawayTarget(admin);
    dbName = `ufrm_restore_race_${Date.now().toString(36)}_${Math.floor(
      Math.random() * 1e9,
    ).toString(36)}`;
    expect(dbName).toMatch(/^[a-z0-9_]{1,63}$/);
    const url = new URL(DATABASE_URL);
    url.pathname = `/${dbName}`;
    await admin.db.script(`CREATE DATABASE ${dbName}`);
    db = await openDb({ databaseUrl: url.href });
  }, 60_000);

  afterAll(async () => {
    await db?.close();
    if (dbName) await admin?.db.script(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin?.close();
  }, 60_000);

  it(`commits both, one rev apart, ${ROUNDS} rounds running`, async () => {
    const T0 = Date.parse('2026-12-18T09:00:00.000Z');
    const iso = (min: number) => new Date(T0 + min * 60_000).toISOString();
    for (let round = 0; round < ROUNDS; round += 1) {
      const created = await createBoard(db!, {
        opId: `op-race-board-${round}`.padEnd(12, 'x'),
        name: `Harbour Intake ${round}`,
        from: null,
        actor: 'auth0|person-a',
        now: iso(0),
      });
      if (created.status !== 'ok') throw new Error('board not created');
      const b = created.board.id;
      // Row ids are global, not per board: each round needs its own.
      const g1 = `race-${round}-g1`;
      const g2 = `race-${round}-g2`;
      const send = (
        opId: string,
        rev: number,
        ops: Parameters<typeof applyBoardOps>[1]['batch']['ops'],
        min: number,
      ) =>
        applyBoardOps(db!, {
          boardId: b,
          batch: { opId, baseRev: rev, ops },
          actor: 'auth0|person-a',
          canLinkQuotations: true,
          now: iso(min),
        });
      await send(
        `op-race-a-${round}`.padEnd(12, 'x'),
        0,
        [
          {
            kind: 'row.create',
            row: { id: g1, parentId: null, level: 1, position: 1000, name: 'A' },
          },
        ],
        0,
      );
      // A second session: its version holds the one group above.
      await send(
        `op-race-b-${round}`.padEnd(12, 'x'),
        1,
        [{ kind: 'row.update', id: g1, fields: { name: { from: 'A', to: 'B' } } }],
        60,
      );
      const version = (await listVersions(db!, b, iso(61))).find((v) => v.rev === 1)!;
      const target = (await readVersion(db!, b, version.id, iso(61)))!.payload;

      const [restore, ops] = await Promise.all([
        restoreBoardVersion(db!, {
          boardId: b,
          versionId: version.id,
          opId: `op-race-r-${round}`.padEnd(12, 'x'),
          actor: 'auth0|person-b',
          canLinkQuotations: true,
          now: iso(62),
        }),
        send(
          `op-race-c-${round}`.padEnd(12, 'x'),
          2,
          [
            {
              kind: 'row.create',
              row: { id: g2, parentId: null, level: 1, position: 2000, name: 'C' },
            },
          ],
          62,
        ),
      ]);
      if (restore.status !== 'ok' || ops.status !== 'ok') throw new Error('both must answer ok');
      const revs = [restore.result.rev, ops.result.rev].sort();
      expect(revs).toEqual([3, 4]);
      const feed = (await readChanges(db!, 'board', b, 2))!;
      expect(new Set(feed.changes.map((c) => c.rev))).toEqual(new Set([3, 4]));
      const live = (await readBoardPayload(db!, b))!;
      if (restore.result.rev === 4) {
        // The restore saw the ops batch's group and took it away again.
        expect(live.rows.map((r) => [r.id, r.name])).toEqual(
          target.rows.map((r) => [r.id, r.name]),
        );
      } else {
        // The ops batch landed on the restored board.
        expect(live.rows.map((r) => r.id).sort()).toEqual([g1, g2]);
        expect(live.rows.find((r) => r.id === g1)!.name).toBe('A');
      }
    }
    restoreRacesRun++;
  }, 120_000);
});

// THE TRIPWIRE, and it is declared last on purpose: Vitest runs top-level tests
// in declaration order, so by the time this executes the suites above have
// either run or been skipped. CI is the one environment where a skip is a
// FAILURE -- the whole point of this branch is that these stopped being untested,
// and a silent skip would hand the suite back its false green. Asserting the
// counters rather than just the env var closes the gap where `describe.skipIf`
// grows a second condition and nobody notices; one counter per defect closes the
// gap where one suite goes quiet and the others cover for it.
it.skipIf(!process.env.CI)('CI must actually run the locking proofs, not skip them', () => {
  expect(DATABASE_URL, SKIP_NOTE).not.toBe('');
  expect(racesRun, 'the write-lock races were collected but never executed').toBeGreaterThan(0);
  expect(bootstrapRacesRun, 'the bootstrap race was collected but never executed').toBeGreaterThan(
    0,
  );
  expect(
    boundedWaitsProven,
    'nothing proved the lock wait is bounded rather than forever',
  ).toBeGreaterThan(0);
  expect(
    seedRefusalsProven,
    'nothing proved an empty CONFIGURED database refuses the demo seed by default',
  ).toBeGreaterThan(0);
  expect(
    lastAdminRacesProven,
    'nothing proved two concurrent demotions cannot both pass the last-admin guard',
  ).toBeGreaterThan(0);
  expect(
    driverDatesProven,
    'nothing proved the Neon driver reads every Work Order date as text',
  ).toBe(2);
  expect(
    restoreRacesRun,
    'nothing proved a time machine restore and an ops batch serialise on one board',
  ).toBeGreaterThan(0);
});
