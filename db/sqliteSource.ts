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
//
// ONE TABLE IS DERIVED RATHER THAN READ, and it is the third copy of one rule.
// `resource_quarter` was added after this file stopped being written to, so the
// SQLite store has no such table -- and because the three commands above read it
// THROUGH db/snapshot.ts, whose READ_STATEMENTS now ends with `SELECT * FROM
// resource_quarter ORDER BY seq`, all three broke the moment that statement was
// added. `npm run push:live` is the one command that moves the real client
// dataset, so "the old file can no longer be read" is not a cost this can pay.
//
// THE RULE, which this repo writes in three places and which they must agree on:
//
//   every quarter a resource has at least one allocation in, plus
//   `meta.period_label` for a resource with no allocations at all.
//
// The other two copies are the backfill in db/migrations/0003_resource_quarter.sql
// (every database that already holds a snapshot) and `migrateV9toV10` in
// src/state/migrations.ts (imported JSON). db/migration0003.test.ts holds all
// three to one fixture -- this one over a throwaway SQLite file, so it is checked
// in CI and not only on the one machine that has data/cockpit.db. On that machine
// `npm run check:fidelity` checks it again the way that actually matters: it reads
// these derived rows and compares them cell by cell with what the write path put
// in Postgres.
//
// It goes with the file: this module is deleted when data/cockpit.db is, and the
// rule drops back to two copies then.
//
// ONE COLUMN IS DEFAULTED RATHER THAN READ, for the same reason one table is
// derived: `project.archived` (schema v11) also postdates this file, so
// `SELECT *` returns rows without it and the shared mapper reads `undefined`
// into a `boolean NOT NULL`. MISSING_COLUMNS below supplies `false`, which is
// what db/migrations/0004_project_archived.sql writes on the other path. The
// two must agree, and db/sqliteSource.test.ts pins that they do.
//
// `project.manual_rank` (schema v12) is the second, defaulted to `null` -- the
// value db/migrations/0005_project_manual_rank.sql leaves in a column it adds
// with no DEFAULT. Nullable, so it would not fail a write the way `archived`
// did; it is supplied anyway so the mapper never reads `undefined` into a
// `number | null` and check:fidelity compares a real cell.
//
// `sow.owner`, `sow.start_date` and `sow.end_date` (schema v13) are the third,
// fourth and fifth, all `null` -- what db/migrations/0006_sow_owner_term.sql
// leaves -- for the same reason.
//
// A SECOND TABLE IS PRESENTED RATHER THAN READ: `project_name` (schema v14),
// the project-name masterdata. Nothing to derive -- which names are standard is
// a decision the file never recorded -- so it is presented EMPTY, which is what
// db/migrations/0007_project_name.sql creates and `migrateV13toV14` supplies.
// It is in CLEAR_ORDER, so by the dividing line below it is grown here rather
// than carved out of the fidelity check.
//
// A THIRD, `plan_link` (schema v15), is presented empty on the same argument:
// no plan was ever linked to a quotation in the file.
//
// A FOURTH, `devops_tag_rule` (schema v15), likewise: no tag was ever ruled on.
//
// A FIFTH, `burn_archive` (schema v16), likewise: no burn line was ever archived. A SIXTH,
// `delivery_config` (v16), is the one singleton and is presented as migration 0009 inserts it:
// the single row, factor 1 (a story point is a man-day), which is what `migrateV15toV16` supplies.

import { DatabaseSync } from 'node:sqlite';
import type { Queryable } from './pg.ts';

/**
 * The columns SQLite stored as INTEGER 0/1 and Postgres stores as `boolean`.
 * Keyed by column name, which is unambiguous here: `premium_flex` exists only on
 * skill_profile, and `descoped` and `archived` only on project. Converting at
 * this boundary is what lets the mapper read `r.descoped` as the boolean the
 * generated row type says it is, from either store.
 */
const BOOLEAN_COLUMNS = new Set(['premium_flex', 'descoped', 'archived']);

/**
 * Columns this file PREDATES, and the value to present instead.
 *
 * The same argument as DERIVED_TABLE, one level down: `resource_quarter` was a
 * whole table added after the file stopped being written to, and `archived` is
 * a column added after it (schema v11, db/migrations/0004_project_archived.sql).
 * `SELECT *` therefore returns a project row with no `archived` key at all, the
 * mapper's `archived: r.archived` reads `undefined`, and `writeSnapshot` then
 * offers that to a `boolean NOT NULL` column -- so `npm run push:live`, the one
 * command that moves the real client dataset, fails on all 23 projects.
 *
 * `false` and not `true`, for the reason the migration's own header gives: every
 * project in this file was in the plan, and it is the value
 * `ALTER TABLE ... DEFAULT false` writes on the Postgres side. The two paths
 * into the new schema have to agree, and this is the third place that rule is
 * written -- the other two being that migration and `migrateV10toV11`.
 *
 * KEYED BY TABLE, unlike BOOLEAN_COLUMNS, and the difference is forced rather
 * than stylistic. A conversion can key on the column NAME because the key being
 * present in the row already proves which table the row came from. A default
 * cannot: an absent key looks identical on a `sow` row and a `project` row, so
 * a name-keyed default would staple `archived` onto every table in the file and
 * `npm run check:fidelity` -- which compares cell by cell, per table -- would
 * report a phantom column on all of them.
 *
 * Only ever ADDS a missing key. A file that does carry the column keeps its own
 * value, and BOOLEAN_COLUMNS above converts it.
 */
const MISSING_COLUMNS: Record<string, Record<string, unknown>> = {
  project: { archived: false, manual_rank: null },
  // Schema v13, db/migrations/0006_sow_owner_term.sql: added with no DEFAULT, so
  // NULL -- "not stated", and no end date reads as open. The file predates all
  // three, and supplying them keeps check:fidelity comparing real cells.
  sow: { owner: null, start_date: null, end_date: null },
};

/** The table a `SELECT * FROM <table> ORDER BY seq` reads, or null if unclear. */
function tableOf(sql: string): string | null {
  const match = /\bfrom\s+([a-z_][a-z0-9_]*)/i.exec(sql);
  return match ? match[1]!.toLowerCase() : null;
}

function normalise(rows: unknown[], table: string | null): unknown[] {
  // Looked up ONCE per result set, not per row: all but one table has no
  // entry, so the common case is a single undefined check below.
  const defaults = table !== null ? MISSING_COLUMNS[table] : undefined;
  return rows.map((row) => {
    const record = row as Record<string, unknown>;
    let converted: Record<string, unknown> | null = null;
    if (defaults) {
      for (const [key, value] of Object.entries(defaults)) {
        if (key in record) continue; // the file has it; leave it to BOOLEAN_COLUMNS
        converted ??= { ...record };
        converted[key] = value;
      }
    }
    for (const key of Object.keys(record)) {
      if (!BOOLEAN_COLUMNS.has(key)) continue;
      converted ??= { ...record };
      converted[key] = record[key] === 1 || record[key] === true;
    }
    return converted ?? record;
  });
}

/**
 * The statement db/snapshot.ts's READ_STATEMENTS sends for a presented table,
 * and -- because `orderBy()` there picks `seq` off the catalogue -- the same
 * string scripts/live-store.mjs's `readAllRows` builds. Compared
 * whitespace-collapsed and lower-cased, so neither caller has to match it byte
 * for byte.
 */
/** The presented singletons, which are read by `id = 1` as db/snapshot.ts reads `rate_config`, not by `seq`. */
const SINGLETONS: ReadonlySet<string> = new Set(['delivery_config']);

const readOf = (table: string): string =>
  SINGLETONS.has(table)
    ? `select * from ${table} where id = 1`
    : `select * from ${table} order by seq`;

/**
 * THE RULE, in SQLite dialect. `week_key` is 'YYYY-MM-Wn', so substr(...,6,2) is
 * MM, substr(...,3,2) is YY and substr(...,1,7) is the month key -- the same
 * offsets db/migrations/0003_resource_quarter.sql uses on the same strings. The
 * quarter arithmetic matches quarterKeyOf() in src/engine/time.ts exactly:
 * q = floor((mm - 1) / 3) + 1. SQLite's integer division truncates toward zero
 * and mm - 1 is in [0, 11], so it IS floor here, as it is in Postgres.
 *
 * TWO PROPERTIES ARE LOAD-BEARING, and `compareRows` in scripts/live-store.mjs
 * reports a false difference if either slips:
 *
 *   * the columns come out in CATALOGUE order -- resource_id, quarter_key, seq --
 *     because that is the order the Postgres side of the comparison has;
 *   * `seq` starts at 0, has no gaps, and IS the order the rows arrive in.
 *     assembleSnapshot reads ORDER BY seq, so array order is seq order, and
 *     writeSnapshot re-assigns seq from the array index -- a gap here becomes a
 *     renumbering there and every row past it differs.
 *
 * Ordered by the person's array position, then the quarter's FIRST MONTH, then
 * the quarter key. Ordering on quarter_key alone would be wrong across a year
 * boundary: 'Q1.27' < 'Q3.26' lexically. `min(substr(week_key, 1, 7))` is what
 * carries the chronology, and quarter_key is only the tiebreak.
 */
const DERIVED_SQL = `
  WITH from_allocations AS (
    SELECT a.resource_id                      AS resource_id,
           printf('Q%d.%s',
                  (CAST(substr(a.week_key, 6, 2) AS INTEGER) - 1) / 3 + 1,
                  substr(a.week_key, 3, 2))   AS quarter_key,
           min(substr(a.week_key, 1, 7))      AS first_month
      FROM allocation a
     GROUP BY 1, 2
  ),
  -- Disjoint from the above by construction (the NOT EXISTS), so UNION ALL:
  -- there is no duplicate for a dedupe to remove, and dropping the dedupe keeps
  -- this the same shape as the migration it has to agree with.
  from_period AS (
    SELECT r.id                                     AS resource_id,
           m.period_label                           AS quarter_key,
           (SELECT min(month_key) FROM period_month) AS first_month
      FROM resource r
     CROSS JOIN meta m
     WHERE NOT EXISTS (SELECT 1 FROM allocation a WHERE a.resource_id = r.id)
  ),
  membership AS (
    SELECT * FROM from_allocations
    UNION ALL
    SELECT * FROM from_period
  )
  SELECT m.resource_id AS resource_id,
         m.quarter_key AS quarter_key,
         row_number() OVER (ORDER BY r.seq, m.first_month, m.quarter_key) - 1 AS seq
    FROM membership m
    JOIN resource r ON r.id = m.resource_id
   ORDER BY seq
`;

/**
 * `project_name`, presented empty: no rows, in SQLite dialect (`WHERE 0`), so it
 * goes through the same `prepare().all()` as every other read.
 */
const EMPTY_PROJECT_NAME_SQL = 'SELECT NULL AS id, NULL AS seq, NULL AS name WHERE 0';

/** `plan_link` (schema v15), presented empty for the same reason: no plan was ever linked. Columns in catalogue order. */
const EMPTY_PLAN_LINK_SQL = 'SELECT NULL AS project_id, NULL AS plan_id, NULL AS seq WHERE 0';

/** `devops_tag_rule` (schema v15), presented empty: no tag was ever ruled on. Columns in catalogue order. */
const EMPTY_DEVOPS_TAG_RULE_SQL = 'SELECT NULL AS tag, NULL AS project_name, NULL AS seq WHERE 0';

/** `burn_archive` (schema v16), presented empty: no burn line was ever archived. Columns in catalogue order. */
const EMPTY_BURN_ARCHIVE_SQL = 'SELECT NULL AS project_name, NULL AS seq WHERE 0';

/** `delivery_config` (schema v16), presented as its migration creates it: the one row, 1 man-day per story point. */
const DELIVERY_CONFIG_SQL = 'SELECT 1 AS id, 1.0 AS md_per_sp';

/**
 * The tables this source presents but does not hold, and the statement that
 * answers each one's read. See the header.
 */
const PRESENTED: Readonly<Record<string, string>> = {
  resource_quarter: DERIVED_SQL,
  project_name: EMPTY_PROJECT_NAME_SQL,
  plan_link: EMPTY_PLAN_LINK_SQL,
  devops_tag_rule: EMPTY_DEVOPS_TAG_RULE_SQL,
  burn_archive: EMPTY_BURN_ARCHIVE_SQL,
  delivery_config: DELIVERY_CONFIG_SQL,
};

/**
 * The statement that actually reaches `db.prepare`.
 *
 * Substituted HERE rather than narrowed in `readLayout`, whose own comment
 * forbids that: the layout is read from the Postgres catalogue precisely so a
 * schema change cannot leave the fidelity check quieter than the schema, and
 * carving one table out of it would do exactly that. This is the other end --
 * the source grows the table instead.
 *
 * THAT IS THIS TABLE'S ANSWER, NOT EVERY TABLE'S, and the second case came along
 * and took the other one. `app_user` is in Postgres from migration 0003 and has
 * never been in this file either -- but the push does not WRITE it, so an empty
 * one synthesised here would be compared against the target's real users and
 * fail the verification on every push. scripts/live-store.mjs's `NOT_COMPARED`
 * carves that one out of the layout instead.
 *
 * THE DIVIDING LINE IS `CLEAR_ORDER`: a table the push writes is grown here, a
 * table it does not is excluded there, and scripts/live-store.test.mjs asserts
 * that nothing crosses it.
 *
 * Anything else naming the derived table THROWS instead of being answered with
 * the whole set. A filtered or aggregated read of a table that is not there
 * would come back looking like a real answer, and a wrong row count on this path
 * is a wrong push of the real dataset.
 */
function resolveStatement(sql: string): string {
  const normalised = sql.trim().replace(/;+$/, '').replace(/\s+/g, ' ').toLowerCase();
  for (const [table, answer] of Object.entries(PRESENTED)) {
    if (normalised === readOf(table)) return answer;
    if (!normalised.includes(table)) continue;
    throw new Error(
      `openSqliteSource: ${table} is DERIVED here, not stored, and only ` +
        `\`${readOf(table)}\` is answered -- got \`${sql.trim()}\`. See the header.`,
    );
  }
  return sql;
}

export interface SqliteSource extends Queryable {
  /**
   * Every table this source presents, alphabetically -- the file's own, plus the
   * presented ones, so a caller enumerating it sees the same set db/snapshot.ts
   * reads. Used by the row-level fidelity check.
   */
  tableNames(): string[];
  close(): void;
}

/** Open `file` for reading. Throws if it is not there -- callers check first. */
export function openSqliteSource(file: string): SqliteSource {
  const db = new DatabaseSync(file, { readOnly: true });
  const run = (sql: string): unknown[] => {
    const resolved = resolveStatement(sql);
    // The ORIGINAL sql names the table, not the resolved one: the derived
    // `resource_quarter` read is rewritten into a statement that selects FROM
    // allocation, and taking the table off that would apply project defaults
    // to the wrong rows if the map ever grew an entry for it.
    return normalise(db.prepare(resolved).all(), tableOf(sql));
  };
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
      const stored = (
        db
          .prepare(
            `SELECT name FROM sqlite_master WHERE type = 'table'
               AND name NOT LIKE 'sqlite_%' ORDER BY name`,
          )
          .all() as Array<{ name: string }>
      ).map((r) => r.name);
      // Re-sorted rather than spliced in at a known position: JS's default
      // string sort is code-unit order, which is what SQLite's ORDER BY name
      // already gave (BINARY collation, and every table name here is lowercase
      // and underscores), so the merged list stays in the order the doc promises.
      return [...stored, ...Object.keys(PRESENTED)].sort();
    },
    close(): void {
      db.close();
    },
  };
}
