// The server-side store: one Postgres database, opened once per server process.
//
// Same wire contract as the JSON file it replaced two slices ago (a plain
// AppState snapshot), and now four things neither the file nor the SQLite store
// could do:
//   * a schema -- bad data is rejected by constraints, not by hoping a validator
//     was extended;
//   * atomicity -- a write is one transaction, so a crash mid-write cannot leave
//     a half-written store;
//   * a revision, so two tabs cannot silently overwrite each other;
//   * REAL serialisation of writers. The revision check takes a transaction-
//     scoped advisory lock before it compares, so concurrent writers queue
//     instead of interleaving. SQLite offered one writer behind a busy-timeout;
//     this is what a multi-user editor actually needs, and it is why the store is
//     Postgres. `lockRevision` in db/snapshot.ts explains why the obvious
//     `SELECT ... FOR UPDATE` on the meta row is not enough on its own.
//
// NO LOCAL FILE, AND NO FILESYSTEM BOOTSTRAP. The store is a service now (Neon
// in production, an embedded PGlite database in tests and offline dev), so
// there is no directory to create and no `data/cockpit-state.json` to import --
// that import existed to carry the pre-SQLite JSON store into a new database
// once, and its window has closed. Moving the real dataset in is an explicit,
// confirmed act: scripts/push-live-data.mjs.

import { readFileSync } from 'node:fs';
import { openDb, SEED_FILE, type PgDatabase } from './pg.ts';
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
  /** PGlite storage directory. Absent => in memory. Ignored when `databaseUrl` is set. */
  dataDir?: string;
  /** Where to report what bootstrap did. Defaults to console.log. */
  log?: (message: string) => void;
}

export class StateStore {
  readonly db: PgDatabase;
  private readonly log: (message: string) => void;

  private constructor(db: PgDatabase, log: (message: string) => void) {
    this.db = db;
    this.log = log;
  }

  /**
   * Connect, migrate, and seed if the store is empty.
   *
   * A static factory because connecting is asynchronous and a constructor
   * cannot be. Callers get a store that is ready to serve, rather than one that
   * might still be applying migrations.
   */
  static async open(options: StoreOptions = {}): Promise<StateStore> {
    const log = options.log ?? ((m) => console.log(`[state] ${m}`));
    const db = await openDb({ databaseUrl: options.databaseUrl, dataDir: options.dataDir });
    const store = new StateStore(db, log);
    try {
      await store.bootstrap();
    } catch (e) {
      await db.close();
      throw e;
    }
    return store;
  }

  /**
   * Populate a brand-new database, once, from `db/seed.sql` -- the demo dataset.
   * If that file is missing, the store stays empty and GET answers 204 (the
   * client then seeds it on first write).
   */
  private async bootstrap(): Promise<void> {
    if (await this.has()) return;
    let seed: string;
    try {
      seed = readFileSync(SEED_FILE, 'utf8');
    } catch {
      return;
    }
    await this.db.transact((tx) => tx.script(seed));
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
   */
  write(data: AppState, expectedRevision?: number): Promise<number> {
    return this.db.transact(async (tx) => {
      const current = await lockRevision(tx);
      if (expectedRevision !== undefined && expectedRevision !== current) {
        throw new StaleRevisionError(expectedRevision, current);
      }
      return writeSnapshot(tx, data, current + 1);
    });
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
