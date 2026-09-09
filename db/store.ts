// The server-side store: one SQLite file, opened once per dev/preview server.
//
// Replaces the JSON file that used to sit behind /api/state. Same wire contract
// (a plain AppState snapshot), three things the file could not do:
//   * a schema -- bad data is rejected by constraints, not by hoping a validator
//     was extended;
//   * atomicity -- a write is one transaction, so a crash mid-write cannot leave
//     a half-written store (the old temp-file + rename shared ONE temp path
//     across concurrent requests, which is exactly when it mattered);
//   * a revision -- so two tabs cannot silently overwrite each other.

import { existsSync, readFileSync } from 'node:fs';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { openDb, SEED_FILE, transact } from './sqlite.ts';
import { assembleSnapshot, hasSnapshot, readRevision, writeSnapshot } from './snapshot.ts';
import type { RevisionedSnapshot } from './snapshot.ts';
import { CURRENT_SCHEMA_VERSION } from '../src/domain/schemaVersion.ts';
import type { AppState } from '../src/domain/types.ts';

export interface StoreOptions {
  /** Path to the SQLite file, e.g. `<root>/data/cockpit.db`. */
  dbFile: string;
  /** Legacy JSON store imported once when the database is new. */
  legacyJsonFile?: string;
  /** Where to report what bootstrap did. Defaults to console.log. */
  log?: (message: string) => void;
}

export class StateStore {
  readonly db: DatabaseSync;
  private readonly log: (message: string) => void;

  constructor(options: StoreOptions) {
    this.log = options.log ?? ((m) => console.log(`[state] ${m}`));
    mkdirSync(path.dirname(options.dbFile), { recursive: true });
    this.db = openDb(options.dbFile);
    this.bootstrap(options);
  }

  /**
   * Populate a brand-new database, once. Priority:
   *   1. an existing `data/cockpit-state.json` -- so nobody loses their working
   *      data by pulling this change;
   *   2. `db/seed.sql` -- the demo dataset;
   *   3. nothing, and GET answers 204 (the client then seeds it on first write).
   *
   * A legacy JSON below the current schema version is deliberately NOT imported.
   * The migration chain is browser code (state/migrations.ts) and this process
   * will not fork a second copy of it: the file is left alone and the user is
   * told to load it through the app's Import, which migrates and then PUTs.
   */
  private bootstrap({ legacyJsonFile }: StoreOptions): void {
    if (hasSnapshot(this.db)) return;

    if (legacyJsonFile && existsSync(legacyJsonFile)) {
      const name = path.basename(legacyJsonFile);
      try {
        const parsed = JSON.parse(readFileSync(legacyJsonFile, 'utf8')) as AppState;
        const version = typeof parsed.schemaVersion === 'number' ? parsed.schemaVersion : 0;
        if (version === CURRENT_SCHEMA_VERSION) {
          const revision = this.write(parsed);
          this.log(
            `imported ${name} (schema v${version}) into the database at revision ${revision}. ` +
              `The JSON file is left in place as a backup and is no longer read.`,
          );
          return;
        }
        this.log(
          `${name} is schema v${version}, this build writes v${CURRENT_SCHEMA_VERSION}. ` +
            `Not importing it here -- open the app and use Data > Import so the ` +
            `migration chain runs, then it will be saved to the database.`,
        );
        return;
      } catch (e) {
        this.log(`could not read ${name}: ${e instanceof Error ? e.message : String(e)}`);
        return;
      }
    }

    if (existsSync(SEED_FILE)) {
      transact(this.db, () => this.db.exec(readFileSync(SEED_FILE, 'utf8')));
      this.log(`new database seeded from db/seed.sql at revision ${readRevision(this.db)}`);
    }
  }

  /** True once the store holds a snapshot. */
  has(): boolean {
    return hasSnapshot(this.db);
  }

  read(): RevisionedSnapshot {
    return assembleSnapshot(this.db);
  }

  revision(): number {
    return readRevision(this.db);
  }

  /**
   * Replace the snapshot and return the new revision.
   *
   * `expectedRevision` is the optimistic-concurrency check: pass the revision the
   * client last saw and the write is refused (StaleRevisionError) if the store
   * has moved on. The comparison happens INSIDE the transaction, so it cannot
   * race a concurrent writer. Pass undefined to force the write.
   */
  write(data: AppState, expectedRevision?: number): number {
    return transact(this.db, () => {
      const current = readRevision(this.db);
      if (expectedRevision !== undefined && expectedRevision !== current) {
        throw new StaleRevisionError(expectedRevision, current);
      }
      return writeSnapshot(this.db, data, current + 1);
    });
  }

  close(): void {
    this.db.close();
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
