// Did each migration's EFFECT survive? The check docs/backlog.md asked for
// under "Nothing re-runs a migration's backfill if a client overwrites it".
//
// WHY A MIGRATION CAN BE UNDONE WITHOUT ANYONE NOTICING. `schema_migrations`
// records that a migration RAN, not that what it wrote is still there.
// `0003_resource_quarter` applied cleanly on 2026-09-10 and its rows were gone
// within the day: `writeSnapshot` clears every CLEAR_ORDER table and re-inserts
// from the AppState it is handed, and a tab open since before the migration
// handed it a snapshot with no such field. The store sat at the new schema
// version with an empty roster table until it was repaired by hand.
// `StaleSchemaError` (db/store.ts) now refuses that write; nothing checked the
// outcome.
//
// WHAT THIS IS. One invariant per migration that POPULATED something, each a
// SQL predicate that is true when the effect is gone, asked only of a database
// that has recorded that migration. A broken invariant is reported, not
// repaired: the repair is a data decision (which quarter, which rows), and the
// recorded incident is the argument for a person making it.
//
// WHAT IS DELIBERATELY NOT HERE:
//   * 0001's seed. An empty snapshot is EmptyStoreError, which already stops
//     the server (db/store.ts).
//   * 0012's page-access backfill. Every grant can legitimately be set to None
//     or removed, so "user_page_access is empty" is not evidence of anything.
//   * Tables a migration only created. Empty is their normal state.
//
// WHO RUNS IT. db/store.ts, after the store opens and after every committed
// snapshot write, which is the path that emptied a table last time. It logs
// one `[integrity]` line per broken invariant at error level and never throws:
// refusing to start, or refusing a save, over a state that is already there
// would take the deployment down without restoring a row.

import type { Queryable } from './pg.ts';

/** One migration's lasting effect, stated as the condition under which it is gone. */
export interface MigrationEffect {
  /** The `schema_migrations` id. The check runs only once this is recorded. */
  readonly migration: string;
  /** What is missing, for the log line. Names tables, never values. */
  readonly problem: string;
  /** A boolean SQL expression, TRUE when the effect has been lost. */
  readonly brokenWhen: string;
}

export const MIGRATION_EFFECTS: readonly MigrationEffect[] = [
  {
    // Every person with allocation cells was put on a quarter roster. Cells
    // with no roster row at all are the 2026-09-10 incident's exact shape.
    migration: '0003_resource_quarter',
    problem: '`resource_quarter` is empty while `allocation` holds cells',
    brokenWhen: 'NOT EXISTS (SELECT 1 FROM resource_quarter) AND EXISTS (SELECT 1 FROM allocation)',
  },
  {
    // The singleton every Monitor read and write locks (db/monitor.ts).
    migration: '0009_delivery_settings',
    problem: '`delivery_config` has no row',
    brokenWhen: 'NOT EXISTS (SELECT 1 FROM delivery_config WHERE id = 1)',
  },
  {
    // The workspace singleton every Timelines workspace op locks.
    migration: '0011_timelines',
    problem: "`tl_workspace` has no 'default' row",
    brokenWhen: "NOT EXISTS (SELECT 1 FROM tl_workspace WHERE id = 'default')",
  },
];

/** A broken invariant: which migration's effect is gone, and what is missing. */
export interface IntegrityProblem {
  readonly migration: string;
  readonly problem: string;
}

/** The effects whose migration this database has recorded. Read once, at open. */
export async function recordedEffects(
  db: Queryable,
  effects: readonly MigrationEffect[] = MIGRATION_EFFECTS,
): Promise<MigrationEffect[]> {
  const recorded = new Set(
    (await db.query<{ id: string }>('SELECT id FROM schema_migrations')).map((r) => r.id),
  );
  return effects.filter((e) => recorded.has(e.migration));
}

/** Which of `effects` no longer hold: one SELECT, a column per invariant. */
export async function brokenEffects(
  db: Queryable,
  effects: readonly MigrationEffect[],
): Promise<IntegrityProblem[]> {
  if (effects.length === 0) return [];
  const columns = effects.map((e, i) => `(${e.brokenWhen}) AS broken_${i}`).join(', ');
  const [row] = await db.query<Record<string, unknown>>(`SELECT ${columns}`);
  return effects
    .filter((_, i) => row?.[`broken_${i}`] === true)
    .map(({ migration, problem }) => ({ migration, problem }));
}

/** The invariants of every recorded migration that no longer hold. Empty when all is well. */
export async function checkMigrationEffects(
  db: Queryable,
  effects: readonly MigrationEffect[] = MIGRATION_EFFECTS,
): Promise<IntegrityProblem[]> {
  return brokenEffects(db, await recordedEffects(db, effects));
}

/** The log line for one broken invariant. Greppable by `[integrity]`. */
export function describeIntegrityProblem(problem: IntegrityProblem): string {
  return `[integrity] the effect of migration ${problem.migration} is gone: ${problem.problem}`;
}
