// Read-only `Queryable` over the pre-Postgres SQLite store (`data/cockpit.db`).
//
// The store moved to Postgres; the file did not move with it. Two jobs still
// need to read it, and both of them have to agree with the new store to the bit:
//
//   * scripts/push-live-data.mjs -- the one-time copy of the real dataset into
//     Postgres;
//   * scripts/check-live-fidelity.mjs -- the proof that the copy is exact.
//
// Rather than a second AppState mapper for SQLite, this presents the old file
// through the SAME interface db/pg.ts implements, so db/snapshot.ts's
// `assembleSnapshot` reads either store with one body of code. That is the whole
// point: if the mapper were duplicated, the copy could be right and the original
// wrong and nothing would notice.
//
// READ-ONLY, and parameterless. Every read in db/snapshot.ts is a plain SELECT;
// nothing here has to understand `$1` placeholders, and nothing here writes.
// This module is deleted when data/cockpit.db is (Phase 4).

import { DatabaseSync } from 'node:sqlite';
import type { Queryable } from './pg.ts';

/**
 * The columns SQLite stored as INTEGER 0/1 and Postgres stores as `boolean`.
 * Keyed by column name, which is unambiguous here: `premium_flex` exists only on
 * skill_profile and `descoped` only on project. Converting at this boundary is
 * what lets the mapper read `r.descoped` as the boolean the generated row type
 * says it is, from either store.
 */
const BOOLEAN_COLUMNS = new Set(['premium_flex', 'descoped']);

function normalise(rows: unknown[]): unknown[] {
  return rows.map((row) => {
    const record = row as Record<string, unknown>;
    let converted: Record<string, unknown> | null = null;
    for (const key of Object.keys(record)) {
      if (!BOOLEAN_COLUMNS.has(key)) continue;
      converted ??= { ...record };
      converted[key] = record[key] === 1 || record[key] === true;
    }
    return converted ?? record;
  });
}

export interface SqliteSource extends Queryable {
  /** Every table in the file, alphabetically. Used by the row-level fidelity check. */
  tableNames(): string[];
  close(): void;
}

/** Open `file` for reading. Throws if it is not there -- callers check first. */
export function openSqliteSource(file: string): SqliteSource {
  const db = new DatabaseSync(file, { readOnly: true });
  const run = (sql: string): unknown[] => normalise(db.prepare(sql).all());
  return {
    query<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
      if (params.length > 0) {
        throw new Error('openSqliteSource: read-only and parameterless by design');
      }
      return Promise.resolve(run(sql) as T[]);
    },
    batch(statements: readonly string[]): Promise<unknown[][]> {
      // No multi-statement round trip to save here -- the file is local.
      return Promise.resolve(statements.map(run));
    },
    tableNames(): string[] {
      return (
        db
          .prepare(
            `SELECT name FROM sqlite_master WHERE type = 'table'
               AND name NOT LIKE 'sqlite_%' ORDER BY name`,
          )
          .all() as Array<{ name: string }>
      ).map((r) => r.name);
    },
    close(): void {
      db.close();
    },
  };
}
