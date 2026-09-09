// AppState <-> rows. The only place that knows both shapes.
//
// The engine, the store and every view are untouched by the move to SQLite:
// they still receive exactly the AppState snapshot the JSON file used to hold.
//
// ORDER IS LOAD-BEARING. Floating-point addition is not associative, so summing
// the same estimates in a different sequence can shift a total's last bits and
// move a rendered euro. Every collection therefore carries the array position it
// had in the snapshot (`seq`) and every read is `ORDER BY seq`, reproducing the
// arrays element for element rather than merely set-equal.

import type { DatabaseSync } from 'node:sqlite';
import type {
  DbAllocation,
  DbBusinessDayOverride,
  DbEstimate,
  DbEstimateMonth,
  DbEstimateRow,
  DbMeta,
  DbPeriodMonth,
  DbProject,
  DbProjectEstimateMonth,
  DbProjectWo,
  DbRateConfig,
  DbResource,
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
  Project,
  RateConfig,
  Resource,
  SkillProfile,
  Sow,
} from '../src/domain/types.ts';

/** A snapshot plus the store revision it was read at (for optimistic writes). */
export interface RevisionedSnapshot {
  data: AppState;
  revision: number;
}

const all = <T>(db: DatabaseSync, sql: string): T[] => db.prepare(sql).all() as T[];

// ---------------------------------------------------------------------------
// Read: rows -> AppState
// ---------------------------------------------------------------------------

/** True when the store holds a snapshot (a `meta` row). A migrated-but-empty DB does not. */
export function hasSnapshot(db: DatabaseSync): boolean {
  return (db.prepare('SELECT COUNT(*) AS n FROM meta').get() as { n: number }).n > 0;
}

export function readRevision(db: DatabaseSync): number {
  const row = db.prepare('SELECT revision FROM meta WHERE id = 1').get() as
    | { revision: number }
    | undefined;
  return row?.revision ?? 0;
}

/**
 * Assemble the whole AppState. One query per collection, then a single indexing
 * pass for the two per-project child tables -- no N+1.
 */
export function assembleSnapshot(db: DatabaseSync): RevisionedSnapshot {
  const meta = db.prepare('SELECT * FROM meta WHERE id = 1').get() as DbMeta | undefined;
  if (!meta) throw new Error('assembleSnapshot: the database holds no snapshot (empty `meta`)');
  const rate = db.prepare('SELECT * FROM rate_config WHERE id = 1').get() as
    | DbRateConfig
    | undefined;
  if (!rate) throw new Error('assembleSnapshot: `rate_config` is empty');

  const periodMonths = all<DbPeriodMonth>(db, 'SELECT * FROM period_month ORDER BY seq');
  const estimateMonths = all<DbEstimateMonth>(db, 'SELECT * FROM estimate_month ORDER BY seq');

  const skillProfiles: SkillProfile[] = all<DbSkillProfile>(
    db,
    'SELECT * FROM skill_profile ORDER BY seq',
  ).map((r) => ({
    id: r.id,
    name: r.name,
    premiumFlex: r.premium_flex === 1,
    order: r.ord,
  }));

  const resources: Resource[] = all<DbResource>(db, 'SELECT * FROM resource ORDER BY seq').map(
    (r) => ({
      id: r.id,
      name: r.name,
      area: r.area,
      skillProfileId: r.skill_profile_id,
      order: r.ord,
    }),
  );

  const allocations: Allocation[] = all<DbAllocation>(
    db,
    'SELECT * FROM allocation ORDER BY seq',
  ).map((r) => ({ resourceId: r.resource_id, weekKey: r.week_key, fte: r.fte }));

  // Child rows for every project, indexed once. Ordered by seq so each project's
  // horizon and WO map keep the order they were authored in.
  const monthsByProject = new Map<string, string[]>();
  for (const r of all<DbProjectEstimateMonth>(
    db,
    'SELECT * FROM project_estimate_month ORDER BY project_id, seq',
  )) {
    let list = monthsByProject.get(r.project_id);
    if (!list) monthsByProject.set(r.project_id, (list = []));
    list.push(r.month_key);
  }

  const woByProject = new Map<string, Record<string, string>>();
  for (const r of all<DbProjectWo>(db, 'SELECT * FROM project_wo ORDER BY project_id, seq')) {
    let map = woByProject.get(r.project_id);
    if (!map) woByProject.set(r.project_id, (map = {}));
    map[r.quarter_key] = r.sow_code;
  }

  const projects: Project[] = all<DbProject>(db, 'SELECT * FROM project ORDER BY seq').map((r) => ({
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
    descoped: r.descoped === 1,
    clientEstimate: r.client_estimate,
    creditWo: r.credit_wo,
  }));

  const estimateRows: EstimateRow[] = all<DbEstimateRow>(
    db,
    'SELECT * FROM estimate_row ORDER BY seq',
  ).map((r) => ({
    id: r.id,
    projectId: r.project_id,
    roleLabel: r.role_label,
    skillProfileId: r.skill_profile_id,
    order: r.ord,
    rateOverride: r.rate_override,
  }));

  const estimates: Estimate[] = all<DbEstimate>(db, 'SELECT * FROM estimate ORDER BY seq').map(
    (r) => ({ rowId: r.row_id, monthKey: r.month_key, fte: r.fte }),
  );

  // `label` and `overrideValue` are optional on Sow. Absent and null read the
  // same to every consumer (`?? null`), but omitting reproduces the snapshot the
  // JSON store held, so an export diff stays clean.
  const sows: Sow[] = all<DbSow>(db, 'SELECT * FROM sow ORDER BY seq').map((r) => {
    const sow: Sow = { code: r.code, order: r.ord };
    if (r.label !== null) sow.label = r.label;
    if (r.override_value !== null) sow.overrideValue = r.override_value;
    return sow;
  });

  const businessDayOverrides: BusinessDayOverride[] = all<DbBusinessDayOverride>(
    db,
    'SELECT * FROM business_day_override ORDER BY seq',
  ).map((r) => ({ monthKey: r.month_key, businessDays: r.business_days }));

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
    projects,
    estimateRows,
    estimates,
    sows,
    rateConfig,
    businessDayOverrides,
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
 */
const CLEAR_ORDER = [
  'estimate',
  'estimate_row',
  'project_wo',
  'project_estimate_month',
  'project',
  'sow',
  'allocation',
  'resource',
  'skill_profile',
  'business_day_override',
  'estimate_month',
  'period_month',
  'rate_config',
  'meta',
] as const;

const bool = (b: boolean): number => (b ? 1 : 0);

/**
 * Replace the stored snapshot with `data`, returning the new revision.
 *
 * MUST be called inside a transaction (see `transact`): it clears every table
 * before re-inserting, so a failure partway through has to roll back. Any
 * constraint violation -- an unknown funding source, a negative FTE, an estimate
 * pointing at a row that isn't there -- aborts the whole write. That is the
 * point of the schema: bad data cannot reach the engine.
 *
 * Whole-snapshot rather than per-mutation writes, deliberately: ~660 rows inside
 * one transaction already buys atomicity, the queryable file and the revision
 * check. Granular writes are a follow-up, not a prerequisite.
 */
export function writeSnapshot(db: DatabaseSync, data: AppState, nextRevision: number): number {
  for (const table of CLEAR_ORDER) db.exec(`DELETE FROM ${table}`);

  const skill = db.prepare(
    'INSERT INTO skill_profile (id, seq, name, premium_flex, ord) VALUES (?, ?, ?, ?, ?)',
  );
  data.skillProfiles.forEach((s, seq) =>
    skill.run(s.id, seq, s.name, bool(s.premiumFlex), s.order),
  );

  const resource = db.prepare(
    'INSERT INTO resource (id, seq, name, area, skill_profile_id, ord) VALUES (?, ?, ?, ?, ?, ?)',
  );
  data.resources.forEach((r, seq) =>
    resource.run(r.id, seq, r.name, r.area, r.skillProfileId, r.order),
  );

  const allocation = db.prepare(
    'INSERT INTO allocation (resource_id, week_key, fte, seq) VALUES (?, ?, ?, ?)',
  );
  data.allocations.forEach((a, seq) => allocation.run(a.resourceId, a.weekKey, a.fte, seq));

  const sow = db.prepare(
    'INSERT INTO sow (code, seq, label, override_value, ord) VALUES (?, ?, ?, ?, ?)',
  );
  data.sows.forEach((s, seq) =>
    sow.run(s.code, seq, s.label ?? null, s.overrideValue ?? null, s.order),
  );

  const project = db.prepare(
    `INSERT INTO project
       (id, seq, name, description, ord, created_at, funding_source,
        secondary_source, secondary_pct, descoped, client_estimate, credit_wo)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const projectMonth = db.prepare(
    'INSERT INTO project_estimate_month (project_id, seq, month_key) VALUES (?, ?, ?)',
  );
  const projectWo = db.prepare(
    'INSERT INTO project_wo (project_id, seq, quarter_key, sow_code) VALUES (?, ?, ?, ?)',
  );
  data.projects.forEach((p, seq) => {
    project.run(
      p.id,
      seq,
      p.name,
      p.description,
      p.order,
      p.createdAt,
      p.fundingSource,
      p.fundingSplit?.secondarySource ?? null,
      p.fundingSplit?.secondaryPct ?? null,
      bool(p.descoped),
      p.clientEstimate,
      p.creditWo,
    );
    p.estimateMonths.forEach((m, i) => projectMonth.run(p.id, i, m));
    Object.entries(p.woByQuarter).forEach(([quarter, code], i) =>
      projectWo.run(p.id, i, quarter, code),
    );
  });

  const row = db.prepare(
    `INSERT INTO estimate_row (id, seq, project_id, role_label, skill_profile_id, ord, rate_override)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  data.estimateRows.forEach((r, seq) =>
    row.run(r.id, seq, r.projectId, r.roleLabel, r.skillProfileId, r.order, r.rateOverride),
  );

  const estimate = db.prepare(
    'INSERT INTO estimate (row_id, month_key, fte, seq) VALUES (?, ?, ?, ?)',
  );
  data.estimates.forEach((e, seq) => estimate.run(e.rowId, e.monthKey, e.fte, seq));

  const bdo = db.prepare(
    'INSERT INTO business_day_override (month_key, business_days, seq) VALUES (?, ?, ?)',
  );
  data.businessDayOverrides.forEach((b, seq) => bdo.run(b.monthKey, b.businessDays, seq));

  const periodMonth = db.prepare('INSERT INTO period_month (seq, month_key) VALUES (?, ?)');
  data.period.months.forEach((m, seq) => periodMonth.run(seq, m));

  const estimateMonth = db.prepare('INSERT INTO estimate_month (seq, month_key) VALUES (?, ?)');
  data.estimateMonths.forEach((m, seq) => estimateMonth.run(seq, m));

  const rc = data.rateConfig;
  db.prepare(
    `INSERT INTO rate_config
       (id, currency, baseline_threshold_md, baseline_rate, flex_simple_rate,
        flex_premium_rate, new_flex_simple_rate, new_flex_premium_rate)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    rc.currency,
    rc.baselineThresholdMD,
    rc.baselineRate,
    rc.flexSimpleRate,
    rc.flexPremiumRate,
    rc.newFlexSimpleRate,
    rc.newFlexPremiumRate,
  );

  db.prepare(
    `INSERT INTO meta (id, schema_version, app_name, created_at, updated_at, period_label, revision)
     VALUES (1, ?, ?, ?, ?, ?, ?)`,
  ).run(
    data.schemaVersion,
    data.meta.appName,
    data.meta.createdAt,
    data.meta.updatedAt,
    data.period.label,
    nextRevision,
  );

  return nextRevision;
}
