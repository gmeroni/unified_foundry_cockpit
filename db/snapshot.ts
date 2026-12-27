// AppState <-> rows. The only place that knows both shapes.
//
// The engine, the store and every view are untouched by the move to Postgres:
// they still receive exactly the AppState snapshot the JSON file used to hold.
//
// ORDER IS LOAD-BEARING. Floating-point addition is not associative, so summing
// the same estimates in a different sequence can shift a total's last bits and
// move a rendered euro. Every collection therefore carries the array position it
// had in the snapshot (`seq`) and every read is `ORDER BY seq`, reproducing the
// arrays element for element rather than merely set-equal.
//
// Values are reproduced to the bit with ONE exception: -0 becomes 0, because a
// bound parameter is serialised with String() and String(-0) is "0". No column
// here can carry a meaningful -0 (every float is a rate, an FTE or a percentage,
// all bounded >= 0), and the live store holds none.
//
// ROUND TRIPS ARE THE NEW COST. Against a local file a statement was
// microseconds; against Neon it is a network hop, so both directions are shaped
// to send as few as possible:
//
//   read   ONE batch of 20 parameterless SELECTs -> 1 round trip.
//   write  BEGIN, the THREE lock statements (the `lock_timeout` the bound needs,
//          the advisory lock, the `FOR UPDATE` read), ONE batch of 15 DELETEs,
//          then ONE INSERT per non-empty table (`unnest` of column arrays, so
//          842 rows arrive as 16 statements rather than 842), then COMMIT. 21 at
//          the outside. 21 was measured rather than counted by eye before
//          `project_name` (migration 0007), `plan_link` and `devops_tag_rule`
//          (0008), `burn_archive` and `delivery_config` (0009) each added a
//          table; A3 took the Monitor's three back out of the write
//          (`MONITOR_TABLES`), leaving one `delivery_config` statement that only
//          makes sure the singleton exists.
//
//          This said "the two revision locks" and 19, which undercounted by one
//          for as long as the bound has existed: `lock_timeout` is a statement
//          of its own, deliberately not folded in with the lock (db/locks.ts
//          explains why Postgres's select-list evaluation order makes folding
//          them a coin flip), and it is a round trip whether or not you would
//          call it a lock. data/README.md always counted all three.
//
// The inserts are not folded further into a single data-modifying CTE chain: it
// would save 15 more hops (16 inserts collapsing to one) and cost the reader the
// ability to see, per table, exactly what is written. If a write ever becomes the
// bottleneck, that is the next move -- foreign keys survive it, because their
// triggers fire at the end of the enclosing statement, by which time every CTE
// has inserted.

import { withAdvisoryLock, WRITE_LOCK, WRITE_LOCK_TIMEOUT_MS } from './locks.ts';
import type { PgConnection, Queryable } from './pg.ts';
import { writeMonitorSettings } from './monitorSettings.ts';
import type {
  DbAllocation,
  DbBurnArchive,
  DbBusinessDayOverride,
  DbDeliveryConfig,
  DbDevopsTagRule,
  DbEstimate,
  DbEstimateMonth,
  DbEstimateRow,
  DbMeta,
  DbPeriodMonth,
  DbPlanLink,
  DbProject,
  DbProjectEstimateMonth,
  DbProjectName,
  DbProjectWo,
  DbRateConfig,
  DbResource,
  DbResourceQuarter,
  DbSkillProfile,
  DbSow,
} from './rows.generated.ts';
import type {
  Allocation,
  AppState,
  BusinessDayOverride,
  Estimate,
  EstimateRow,
  FundingSource,
  PlanLink,
  Project,
  ProjectName,
  RateConfig,
  Resource,
  ResourceQuarter,
  SkillProfile,
  Sow,
} from '../src/domain/types.ts';
import type { BurnArchiveEntry, DeliveryConfig, TagRule } from '../src/domain/plan.ts';

/** A snapshot plus the store revision it was read at (for optimistic writes). */
export interface RevisionedSnapshot {
  data: AppState;
  revision: number;
}

// ---------------------------------------------------------------------------
// Read: rows -> AppState
// ---------------------------------------------------------------------------

/**
 * Every read the assembler needs, in one list so it can go out as one batch.
 * The order here IS the result order -- keep the two in step.
 */
const READ_STATEMENTS = [
  'SELECT * FROM meta WHERE id = 1',
  'SELECT * FROM rate_config WHERE id = 1',
  'SELECT * FROM period_month ORDER BY seq',
  'SELECT * FROM estimate_month ORDER BY seq',
  'SELECT * FROM skill_profile ORDER BY seq',
  'SELECT * FROM resource ORDER BY seq',
  'SELECT * FROM allocation ORDER BY seq',
  'SELECT * FROM project_estimate_month ORDER BY project_id, seq',
  'SELECT * FROM project_wo ORDER BY project_id, seq',
  'SELECT * FROM project ORDER BY seq',
  'SELECT * FROM estimate_row ORDER BY seq',
  'SELECT * FROM estimate ORDER BY seq',
  'SELECT * FROM sow ORDER BY seq',
  'SELECT * FROM business_day_override ORDER BY seq',
  // APPENDED, deliberately out of domain order -- it belongs beside `allocation`
  // and cannot go there. `at<T>(n)` below indexes this list POSITIONALLY through
  // an unchecked cast, so inserting mid-list shifts every later index and hands
  // the assembler a well-typed array of the wrong table's rows.
  'SELECT * FROM resource_quarter ORDER BY seq',
  // Appended for the same reason, schema v14. Index 15.
  'SELECT * FROM project_name ORDER BY seq',
  // Appended for the same reason, schema v15. Index 16.
  'SELECT * FROM plan_link ORDER BY seq',
  // Appended for the same reason, schema v15. Index 17.
  'SELECT * FROM devops_tag_rule ORDER BY seq',
  // Appended for the same reason, schema v16. Index 18.
  'SELECT * FROM burn_archive ORDER BY seq',
  // A singleton, appended for the same reason, schema v16. Index 19.
  'SELECT * FROM delivery_config WHERE id = 1',
] as const;

/** True when the store holds a snapshot (a `meta` row). A migrated-but-empty DB does not. */
export async function hasSnapshot(db: Queryable): Promise<boolean> {
  // EXISTS rather than COUNT(*): count is bigint, which Postgres drivers hand
  // back as a STRING to avoid silently truncating past 2^53. `> 0` on a string
  // is a comparison nobody meant to write.
  const rows = await db.query<{ present: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM meta) AS present',
  );
  return rows[0]?.present === true;
}

export async function readRevision(db: Queryable): Promise<number> {
  const rows = await db.query<{ revision: number }>('SELECT revision FROM meta WHERE id = 1');
  return rows[0]?.revision ?? 0;
}

/**
 * The same read, under the lock that makes the optimistic-concurrency check
 * airtight rather than merely likely. Only legal inside a transaction.
 *
 * WHY THE ROW LOCK IS NOT ENOUGH ON ITS OWN, which is subtle and cost a review
 * to find. `writeSnapshot` clears `meta` and re-inserts it, so the row that
 * `FOR UPDATE` locks is DELETED by the transaction holding the lock. Under READ
 * COMMITTED -- what a bare BEGIN gives -- a second writer that blocks on that
 * lock and then sees the row deleted does not retry: the locking clause skips
 * it and the SELECT returns NOTHING. `lockRevision` would fall through to 0, and
 * a client that sent `If-Match: 0` (which the empty-store bootstrap path does)
 * or no If-Match at all would then pass the comparison, delete the winner's
 * `meta` row and write revision 1 over it. A lost update, answered with a 200,
 * and invisible to PGlite because PGlite has a single connection and therefore
 * cannot have two transactions at once.
 *
 * `pg_advisory_xact_lock` locks a NUMBER, which no statement can delete, so
 * writers queue on it whatever the write path does to the rows -- including on
 * a completely empty store, where there is no row to lock at all. It is
 * transaction-scoped, so it is released by COMMIT or ROLLBACK and is safe behind
 * a transaction-mode pooler (Neon's pooled endpoint is PgBouncer).
 *
 * `FOR UPDATE` stays on the read below. It is redundant while every writer
 * takes the advisory lock first, and it is the guard rail for the day one does
 * not -- a granular write path, say, that updates `meta` without replacing it.
 *
 * THE WAIT IS BOUNDED. `pg_advisory_xact_lock` on its own waits forever, so one
 * writer stalled mid-transaction queued every other writer behind it until the
 * connection pool ran out and the route stopped answering at all. It now gives
 * up after WRITE_LOCK_TIMEOUT_MS and throws LockUnavailableError, which db/api.ts
 * answers 503 + `Retry-After` -- a retryable failure for ONE request instead of a
 * hang for all of them. db/locks.ts carries the argument for that bound and for
 * `lock_timeout` over a `pg_try_advisory_xact_lock` retry loop.
 *
 * The `FOR UPDATE` read runs under the same bound, and reports the same error if
 * it is the thing that stalls. Both mean "nothing was written, come back", which
 * is the only distinction the caller acts on.
 *
 * PROVEN, NOT ARGUED: db/concurrency.test.ts runs this race against a real
 * Postgres (a service container in CI), forcing both writers to be parked inside
 * the server at once and checking the lock table to confirm it. Those tests fail
 * against the `FOR UPDATE`-only version -- the forced-write case writes revision
 * 1 over revision N+1, and the conditional case reports 0 as the store's
 * revision. The same file parks a writer behind a lock nobody will release and
 * asserts it comes back bounded and named, which is what proves `lock_timeout`
 * reaches an ADVISORY lock rather than only the tables and rows the manual names.
 * PGlite still cannot reproduce any of it: one connection, so no two
 * transactions, which is why every other test in db/ passed either way.
 */
export function lockRevision(tx: PgConnection): Promise<LockedMeta> {
  return withAdvisoryLock(tx, WRITE_LOCK, WRITE_LOCK_TIMEOUT_MS, async () => {
    const rows = await tx.query<{ revision: number; schema_version: number }>(
      'SELECT revision, schema_version FROM meta WHERE id = 1 FOR UPDATE',
    );
    return { revision: rows[0]?.revision ?? 0, schemaVersion: rows[0]?.schema_version ?? 0 };
  });
}

/**
 * What the write lock reads. `schemaVersion` rides along on the row this already
 * holds FOR UPDATE, so it costs no extra round trip and cannot be read from a
 * different transaction than the revision it is checked with.
 *
 * IT IS HERE BECAUSE OF AN INCIDENT. On 2026-09-10 migration
 * 0003_resource_quarter backfilled 31 membership rows into the production store,
 * and a browser tab that had been open since before the migration autosaved over
 * them -- `CLEAR_ORDER` includes `resource_quarter`, and that tab's `AppState`
 * was a v9 snapshot which has no such field, so the DELETE ran and the re-INSERT
 * had nothing to insert. The store then sat at `schema_version` 9 with an empty
 * roster table and 320 orphaned allocation cells, and the Team Capacity view
 * rendered "Headcount 0" above 11.75 FTE of supply for a month. Nobody deleted
 * anything; a stale client overwrote a migration, silently, and `revision` only
 * went up.
 *
 * The revision check could not catch it: that tab's revision WAS current -- it
 * had been reading and writing happily all along. Being behind on SCHEMA is a
 * different kind of stale from being behind on DATA, and needed its own check.
 */
export interface LockedMeta {
  revision: number;
  schemaVersion: number;
}

/**
 * Assemble the whole AppState. One batched read, then a single indexing pass for
 * the two per-project child tables -- no N+1.
 */
export async function assembleSnapshot(db: Queryable): Promise<RevisionedSnapshot> {
  const results = await db.batch(READ_STATEMENTS);
  const at = <T>(index: number): T[] => results[index] as T[];

  const meta = at<DbMeta>(0)[0];
  if (!meta) throw new Error('assembleSnapshot: the database holds no snapshot (empty `meta`)');
  const rate = at<DbRateConfig>(1)[0];
  if (!rate) throw new Error('assembleSnapshot: `rate_config` is empty');

  const periodMonths = at<DbPeriodMonth>(2);
  const estimateMonths = at<DbEstimateMonth>(3);

  const skillProfiles: SkillProfile[] = at<DbSkillProfile>(4).map((r) => ({
    id: r.id,
    name: r.name,
    premiumFlex: r.premium_flex,
    order: r.ord,
  }));

  const resources: Resource[] = at<DbResource>(5).map((r) => ({
    id: r.id,
    name: r.name,
    area: r.area,
    skillProfileId: r.skill_profile_id,
    order: r.ord,
  }));

  const allocations: Allocation[] = at<DbAllocation>(6).map((r) => ({
    resourceId: r.resource_id,
    weekKey: r.week_key,
    fte: r.fte,
  }));

  // Index 14, not 7: see the note on the last entry of READ_STATEMENTS.
  const resourceQuarters: ResourceQuarter[] = at<DbResourceQuarter>(14).map((r) => ({
    resourceId: r.resource_id,
    quarterKey: r.quarter_key,
  }));

  // Child rows for every project, indexed once. Ordered by seq so each project's
  // horizon and WO map keep the order they were authored in.
  const monthsByProject = new Map<string, string[]>();
  for (const r of at<DbProjectEstimateMonth>(7)) {
    let list = monthsByProject.get(r.project_id);
    if (!list) monthsByProject.set(r.project_id, (list = []));
    list.push(r.month_key);
  }

  const woByProject = new Map<string, Record<string, string>>();
  for (const r of at<DbProjectWo>(8)) {
    let map = woByProject.get(r.project_id);
    if (!map) woByProject.set(r.project_id, (map = {}));
    map[r.quarter_key] = r.sow_code;
  }

  const projects: Project[] = at<DbProject>(9).map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    order: r.ord,
    createdAt: r.created_at,
    fundingSource: r.funding_source as FundingSource,
    fundingSplit:
      r.secondary_source === null || r.secondary_pct === null
        ? null
        : { secondarySource: r.secondary_source as FundingSource, secondaryPct: r.secondary_pct },
    estimateMonths: monthsByProject.get(r.id) ?? [],
    woByQuarter: woByProject.get(r.id) ?? {},
    descoped: r.descoped,
    clientEstimate: r.client_estimate,
    creditWo: r.credit_wo,
    archived: r.archived,
    manualRank: r.manual_rank,
  }));

  const estimateRows: EstimateRow[] = at<DbEstimateRow>(10).map((r) => ({
    id: r.id,
    projectId: r.project_id,
    roleLabel: r.role_label,
    skillProfileId: r.skill_profile_id,
    order: r.ord,
    rateOverride: r.rate_override,
  }));

  const estimates: Estimate[] = at<DbEstimate>(11).map((r) => ({
    rowId: r.row_id,
    monthKey: r.month_key,
    fte: r.fte,
  }));

  // `label` and `overrideValue` are optional on Sow. Absent and null read the
  // same to every consumer (`?? null`), but omitting reproduces the snapshot the
  // JSON store held, so an export diff stays clean. `owner`, `startDate` and
  // `endDate` (schema v13) follow the same rule. The two dates arrive as the
  // 'YYYY-MM-DD' text Postgres sent, never a Date -- db/pg.ts's `keepDateText`.
  const sows: Sow[] = at<DbSow>(12).map((r) => {
    const sow: Sow = { code: r.code, order: r.ord };
    if (r.label !== null) sow.label = r.label;
    if (r.override_value !== null) sow.overrideValue = r.override_value;
    if (r.owner != null) sow.owner = r.owner;
    if (r.start_date != null) sow.startDate = r.start_date;
    if (r.end_date != null) sow.endDate = r.end_date;
    return sow;
  });

  // Index 15: appended after resource_quarter. The masterdata list, in the
  // order it was added in -- it has no `ord`, so seq IS its order.
  const projectNames: ProjectName[] = at<DbProjectName>(15).map((r) => ({
    id: r.id,
    name: r.name,
  }));

  // Index 16: appended after project_name (schema v15). Array order is `seq`.
  const planLinks: PlanLink[] = at<DbPlanLink>(16).map((r) => ({
    projectId: r.project_id,
    planId: r.plan_id,
  }));

  // Index 17: appended after plan_link (schema v15). Array order is `seq`. A NULL
  // project_name is "not project work" and stays null.
  const tagRules: TagRule[] = at<DbDevopsTagRule>(17).map((r) => ({
    tag: r.tag,
    projectName: r.project_name,
  }));

  // Index 18: appended after devops_tag_rule (schema v16). Array order is `seq`.
  const burnArchive: BurnArchiveEntry[] = at<DbBurnArchive>(18).map((r) => ({
    projectName: r.project_name,
  }));

  // Index 19: the singleton, appended (schema v16). Migration 0009 inserts the row
  // and the write path always writes it, so an empty read is a broken database.
  const delivery = at<DbDeliveryConfig>(19)[0];
  if (!delivery) throw new Error('assembleSnapshot: `delivery_config` is empty');
  const deliveryConfig: DeliveryConfig = { mdPerSp: delivery.md_per_sp };

  const businessDayOverrides: BusinessDayOverride[] = at<DbBusinessDayOverride>(13).map((r) => ({
    monthKey: r.month_key,
    businessDays: r.business_days,
  }));

  const rateConfig: RateConfig = {
    currency: rate.currency,
    baselineThresholdMD: rate.baseline_threshold_md,
    baselineRate: rate.baseline_rate,
    flexSimpleRate: rate.flex_simple_rate,
    flexPremiumRate: rate.flex_premium_rate,
    newFlexSimpleRate: rate.new_flex_simple_rate,
    newFlexPremiumRate: rate.new_flex_premium_rate,
  };

  const data: AppState = {
    schemaVersion: meta.schema_version,
    period: { label: meta.period_label, months: periodMonths.map((m) => m.month_key) },
    estimateMonths: estimateMonths.map((m) => m.month_key),
    skillProfiles,
    resources,
    allocations,
    resourceQuarters,
    projects,
    estimateRows,
    estimates,
    sows,
    rateConfig,
    businessDayOverrides,
    projectNames,
    planLinks,
    tagRules,
    deliveryConfig,
    burnArchive,
    meta: { appName: meta.app_name, createdAt: meta.created_at, updatedAt: meta.updated_at },
  };

  return { data, revision: meta.revision };
}

// ---------------------------------------------------------------------------
// Write: AppState -> rows
// ---------------------------------------------------------------------------

/**
 * Tables cleared before a whole-snapshot write, children first. `funding_source`
 * is NOT among them: the enum is reference data owned by the migrations, and the
 * foreign key from `project` is what makes an unknown source unstorable.
 *
 * `app_user` IS NOT AMONG THEM EITHER, for the same reason and with a worse
 * failure mode. It maps an Auth0 `sub` to a role, it is owned by migration 0003,
 * and this app AUTOSAVES -- so a role table in this list would delete every
 * user's permission every few seconds, and the symptom would be an admin panel
 * that keeps emptying itself. Nothing about the write path would look wrong.
 *
 * EXPORTED, AND ASSERTED AGAINST THE CATALOGUE. It used to be private and
 * nothing checked its contents at all: a new table was one `git grep` away from
 * being silently un-cleared (a stale row surviving a write) or silently cleared
 * (this). db/snapshot.test.ts now compares this list against
 * `information_schema.tables` minus a NAMED exclusion list, so adding a table
 * fails a test that asks which of the two it is.
 */
export const CLEAR_ORDER = [
  // Before `project`, which it references (schema v15). `source_import`, its
  // sibling in migration 0008, is deliberately NOT here: it is not snapshot
  // content, for the reason `app_user` is not.
  'plan_link',
  // `devops_tag_rule` and `burn_archive` were here until A3; they are
  // `MONITOR_TABLES` now, below.
  'estimate',
  'estimate_row',
  'project_wo',
  'project_estimate_month',
  'project',
  'sow',
  // No foreign key in or out (a project's name is free text, deliberately --
  // db/migrations/0007_project_name.sql), so its place in the order is free.
  // In the list because it IS snapshot content: left out, a removed standard
  // name would survive the write and be back after the next reload.
  'project_name',
  'allocation',
  // Both children of `resource`, so both before it. `ON DELETE CASCADE` makes
  // this entry technically redundant -- and it stays, because nothing here
  // asserts this list's contents against the catalogue, so an omission is
  // SILENT: the stale membership rows survive the write and a person removed
  // from a quarter is back in it after the next reload.
  'resource_quarter',
  'resource',
  'skill_profile',
  'business_day_override',
  'estimate_month',
  'period_month',
  'rate_config',
  'meta',
] as const;

/**
 * Delivery Monitor's own settings: in the snapshot's READ, not in its WRITE.
 *
 * WHY THEY LEFT CLEAR_ORDER (A3). The Monitor writes them row by row through
 * /api/monitor (db/monitor.ts) and no longer loads the snapshot at all. Left in
 * the clear list, every Financials autosave would delete them and re-insert
 * whatever that tab held when it last loaded -- so a tag rule made on the
 * Monitor would be undone by a Financials editor's next keystroke, silently.
 * That is the stale-client erasure LockedMeta's comment describes, aimed at
 * different tables.
 *
 * STILL READ BY `assembleSnapshot`, so the AppState shape and its schema
 * version do not change: Project Planning's commercial strip reads them from
 * there (server/timelines/commercial.ts), and a schema bump written by a
 * preview would make production refuse the store until it deployed. A save's
 * copies of them are ignored, and src/state/pageOwnership.ts ignores them too.
 *
 * A FULL COPY STILL CARRIES THEM: `writeSnapshot(..., { monitor: 'replace' })`
 * is what the seed generator and the live-data scripts pass.
 */
export const MONITOR_TABLES = ['devops_tag_rule', 'burn_archive', 'delivery_config'] as const;

export interface WriteSnapshotOptions {
  /**
   * 'keep' (the default, and what PUT /api/state uses): leave the Monitor's
   * settings as stored and ignore `data`'s copies. 'replace': write them from
   * `data` too, for a full copy of a store. The default is the one a forgotten
   * argument cannot lose data with.
   */
  monitor?: 'keep' | 'replace';
}

/** A column and the Postgres type its array parameter is cast to. */
type Column = readonly [name: string, type: string];

const TEXT = 'text';
const INT = 'integer';
/** NEVER `real`. That is a 4-byte single and would re-round every euro in the store. */
const FLOAT = 'double precision';
const BOOL = 'boolean';
/**
 * Bound as 'YYYY-MM-DD' text and cast here, so the value never passes through a
 * JavaScript Date on the way in either. db/wire.ts has already refused anything
 * that is not a real calendar date, so the cast cannot fail on a valid PUT.
 */
const DATE = 'date';

/**
 * Insert every row of one table in ONE statement.
 *
 * The rows are transposed into one array per column and handed over as `unnest`
 * arguments, which Postgres zips back into rows in array order. Two properties
 * matter here and neither is incidental:
 *
 *   * the parameter count is the number of COLUMNS, not rows, so the 65535-
 *     parameter ceiling is nowhere near even as the dataset grows;
 *   * the values still travel as bound parameters, so a project description
 *     containing quotes, braces or commas is the driver's problem and not a
 *     string-concatenation bug waiting to happen.
 *
 * A value the column's type cannot take -- an `fte` of "abc" -- fails the cast
 * and aborts the transaction, which is the schema doing the validating.
 */
async function insertAll(
  tx: PgConnection,
  // A literal union, never a string: the name is interpolated into the SQL, so
  // only a table this module owns may reach it (a caller cannot pass input).
  table: (typeof CLEAR_ORDER)[number],
  columns: readonly Column[],
  rows: readonly (readonly unknown[])[],
): Promise<void> {
  if (rows.length === 0) return;
  const names = columns.map(([name]) => name).join(', ');
  const args = columns.map(([, type], i) => `$${i + 1}::${type}[]`).join(', ');
  const params = columns.map((_, i) => rows.map((row) => row[i]));
  await tx.query(`INSERT INTO ${table} (${names}) SELECT * FROM unnest(${args})`, params);
}

/**
 * Replace the stored snapshot with `data`, returning the new revision.
 *
 * MUST be called inside a transaction (see `PgDatabase.transact`): it clears
 * every table before re-inserting, so a failure partway through has to roll
 * back. Any constraint violation -- an unknown funding source, a negative FTE,
 * an estimate pointing at a row that isn't there -- aborts the whole write. That
 * is the point of the schema: bad data cannot reach the engine.
 *
 * Whole-snapshot rather than per-mutation writes, deliberately: 817 rows (the
 * live store, at the time of the Postgres port) inside one transaction already
 * buys atomicity, a queryable store and the revision check. Granular writes are
 * a follow-up, not a prerequisite.
 */
export async function writeSnapshot(
  tx: PgConnection,
  data: AppState,
  nextRevision: number,
  { monitor = 'keep' }: WriteSnapshotOptions = {},
): Promise<number> {
  await tx.batch(CLEAR_ORDER.map((table) => `DELETE FROM ${table}`));

  await insertAll(
    tx,
    'skill_profile',
    [
      ['id', TEXT],
      ['seq', INT],
      ['name', TEXT],
      ['premium_flex', BOOL],
      ['ord', INT],
    ],
    data.skillProfiles.map((s, seq) => [s.id, seq, s.name, s.premiumFlex, s.order]),
  );

  await insertAll(
    tx,
    'resource',
    [
      ['id', TEXT],
      ['seq', INT],
      ['name', TEXT],
      ['area', TEXT],
      ['skill_profile_id', TEXT],
      ['ord', INT],
    ],
    data.resources.map((r, seq) => [r.id, seq, r.name, r.area, r.skillProfileId, r.order]),
  );

  await insertAll(
    tx,
    'allocation',
    [
      ['resource_id', TEXT],
      ['week_key', TEXT],
      ['fte', FLOAT],
      ['seq', INT],
    ],
    data.allocations.map((a, seq) => [a.resourceId, a.weekKey, a.fte, seq]),
  );

  await insertAll(
    tx,
    'resource_quarter',
    [
      ['resource_id', TEXT],
      ['quarter_key', TEXT],
      ['seq', INT],
    ],
    data.resourceQuarters.map((m, seq) => [m.resourceId, m.quarterKey, seq]),
  );

  await insertAll(
    tx,
    'sow',
    [
      ['code', TEXT],
      ['seq', INT],
      ['label', TEXT],
      ['override_value', FLOAT],
      ['ord', INT],
      ['owner', TEXT],
      ['start_date', DATE],
      ['end_date', DATE],
    ],
    data.sows.map((s, seq) => [
      s.code,
      seq,
      s.label ?? null,
      s.overrideValue ?? null,
      s.order,
      s.owner ?? null,
      s.startDate ?? null,
      s.endDate ?? null,
    ]),
  );

  await insertAll(
    tx,
    'project',
    [
      ['id', TEXT],
      ['seq', INT],
      ['name', TEXT],
      ['description', TEXT],
      ['ord', INT],
      ['created_at', TEXT],
      ['funding_source', TEXT],
      ['secondary_source', TEXT],
      ['secondary_pct', FLOAT],
      ['descoped', BOOL],
      ['client_estimate', FLOAT],
      ['credit_wo', TEXT],
      ['archived', BOOL],
      ['manual_rank', INT],
    ],
    data.projects.map((p, seq) => [
      p.id,
      seq,
      p.name,
      p.description,
      p.order,
      p.createdAt,
      p.fundingSource,
      p.fundingSplit?.secondarySource ?? null,
      p.fundingSplit?.secondaryPct ?? null,
      p.descoped,
      p.clientEstimate,
      p.creditWo,
      p.archived,
      p.manualRank,
    ]),
  );

  // The two per-project child tables, flattened across every project. Each row
  // keeps the position it held in THAT project's array, which is what makes the
  // horizon and the WO map read back in the order they were authored.
  await insertAll(
    tx,
    'project_estimate_month',
    [
      ['project_id', TEXT],
      ['seq', INT],
      ['month_key', TEXT],
    ],
    data.projects.flatMap((p) => p.estimateMonths.map((month, i) => [p.id, i, month])),
  );

  await insertAll(
    tx,
    'project_wo',
    [
      ['project_id', TEXT],
      ['seq', INT],
      ['quarter_key', TEXT],
      ['sow_code', TEXT],
    ],
    data.projects.flatMap((p) =>
      Object.entries(p.woByQuarter).map(([quarter, code], i) => [p.id, i, quarter, code]),
    ),
  );

  await insertAll(
    tx,
    'estimate_row',
    [
      ['id', TEXT],
      ['seq', INT],
      ['project_id', TEXT],
      ['role_label', TEXT],
      ['skill_profile_id', TEXT],
      ['ord', INT],
      ['rate_override', FLOAT],
    ],
    data.estimateRows.map((r, seq) => [
      r.id,
      seq,
      r.projectId,
      r.roleLabel,
      r.skillProfileId,
      r.order,
      r.rateOverride,
    ]),
  );

  await insertAll(
    tx,
    'estimate',
    [
      ['row_id', TEXT],
      ['month_key', TEXT],
      ['fte', FLOAT],
      ['seq', INT],
    ],
    data.estimates.map((e, seq) => [e.rowId, e.monthKey, e.fte, seq]),
  );

  await insertAll(
    tx,
    'project_name',
    [
      ['id', TEXT],
      ['seq', INT],
      ['name', TEXT],
    ],
    data.projectNames.map((n, seq) => [n.id, seq, n.name]),
  );

  await insertAll(
    tx,
    'plan_link',
    [
      ['project_id', TEXT],
      ['plan_id', TEXT],
      ['seq', INT],
    ],
    data.planLinks.map((l, seq) => [l.projectId, l.planId, seq]),
  );

  await insertAll(
    tx,
    'business_day_override',
    [
      ['month_key', TEXT],
      ['business_days', INT],
      ['seq', INT],
    ],
    data.businessDayOverrides.map((b, seq) => [b.monthKey, b.businessDays, seq]),
  );

  await insertAll(
    tx,
    'period_month',
    [
      ['seq', INT],
      ['month_key', TEXT],
    ],
    data.period.months.map((m, seq) => [seq, m]),
  );

  await insertAll(
    tx,
    'estimate_month',
    [
      ['seq', INT],
      ['month_key', TEXT],
    ],
    data.estimateMonths.map((m, seq) => [seq, m]),
  );

  const rc = data.rateConfig;
  await tx.query(
    `INSERT INTO rate_config
       (id, currency, baseline_threshold_md, baseline_rate, flex_simple_rate,
        flex_premium_rate, new_flex_simple_rate, new_flex_premium_rate)
     VALUES (1, $1, $2, $3, $4, $5, $6, $7)`,
    [
      rc.currency,
      rc.baselineThresholdMD,
      rc.baselineRate,
      rc.flexSimpleRate,
      rc.flexPremiumRate,
      rc.newFlexSimpleRate,
      rc.newFlexPremiumRate,
    ],
  );

  if (monitor === 'replace') {
    await writeMonitorSettings(tx, {
      tagRules: data.tagRules,
      burnArchive: data.burnArchive,
      deliveryConfig: data.deliveryConfig,
    });
  } else {
    // Migration 0009 inserts the singleton; this keeps `assembleSnapshot`
    // working on a store that somehow lost it, without overwriting a factor
    // the Monitor set.
    await tx.query(
      'INSERT INTO delivery_config (id, md_per_sp) VALUES (1, 1) ON CONFLICT (id) DO NOTHING',
    );
  }

  await tx.query(
    `INSERT INTO meta (id, schema_version, app_name, created_at, updated_at, period_label, revision)
     VALUES (1, $1, $2, $3, $4, $5, $6)`,
    [
      data.schemaVersion,
      data.meta.appName,
      data.meta.createdAt,
      data.meta.updatedAt,
      data.period.label,
      nextRevision,
    ],
  );

  return nextRevision;
}
