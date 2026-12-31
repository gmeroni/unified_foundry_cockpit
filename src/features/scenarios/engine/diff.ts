/**
 * The three-way diff behind "apply a scenario": what the scenario changed since
 * it was copied (base -> scenario), what the live plan changed meanwhile
 * (base -> live), and the plan that results from putting the first on top of
 * the second. docs/design/2026-12-scenarios.md, "What the three-way diff
 * compares", is the specification; this is its implementation.
 *
 * ITEMS. Every editable thing in a plan is an item with a stable key (`ITEM
 * KINDS` below). Records (a project, an estimate row, a person, a WO, ...) are
 * compared FIELD BY FIELD once both sides still hold them, so two people
 * changing different fields of one project do not collide. Sparse cells (an
 * estimate month, an allocation week) are one value each, absent meaning 0.
 * The rate card is one item per rate.
 *
 * THE RULE, per item or field, with B base, S scenario and L live:
 *   S equals B                    nothing to apply: the live value stays
 *   S differs, L equals B         CLEAN: the scenario's value is applied
 *   both differ, S equals L       SAME: already in the live plan, nothing to do
 *   both differ, S differs from L CONFLICT: the live value stays unless the
 *                                 person picks the scenario's for this item
 * A record one side deleted and the other edited, or one both sides added with
 * different content, is a conflict on the whole record.
 *
 * NOTHING HERE PRICES ANYTHING. Euro effects are `computeCost` on the live plan
 * against the merged one (compare.ts); this file only decides what the merged
 * plan is, and refuses one that would not survive the database's own rules
 * (`mergeProblems`).
 */

import type {
  Allocation,
  AppState,
  BusinessDayOverride,
  Estimate,
  EstimateRow,
  ID,
  MonthKey,
  Project,
  ProjectName,
  RateConfig,
  Resource,
  ResourceQuarter,
  SkillProfile,
  Sow,
} from '@/domain/types';
import { quarterKeyOf } from '@/engine';
import { unionEstimateMonths } from '@/state/slices/shared';
import { validateAppState } from '@/state/validation';
import { sameValue } from './plan';

/** What kind of thing an item is. Also the prefix of its key. */
export type ItemKind =
  | 'project'
  | 'row'
  | 'estimate'
  | 'resource'
  | 'allocation'
  | 'roster'
  | 'sow'
  | 'skill'
  | 'name'
  | 'days'
  | 'rate'
  | 'period';

export type ChangeStatus = 'clean' | 'same' | 'conflict';

/**
 * One difference the scenario makes. `field` is null when the change is the
 * whole item: an addition, a removal, a cell's value, a rate, the period.
 */
export interface ItemChange {
  /** `<kind>:<key>` or `<kind>:<key>#<field>`; what a resolution names. */
  readonly id: string;
  readonly kind: ItemKind;
  /** The item key within its kind: a project id, `rowId@month`, a rate name. */
  readonly key: string;
  readonly field: string | null;
  readonly status: ChangeStatus;
  /** The values on each side; `undefined` means absent (or 0 for a cell). */
  readonly base: unknown;
  readonly scenario: unknown;
  readonly live: unknown;
  /**
   * The project the change belongs to, for grouping: a project's own change, an
   * estimate row's, a cell's. Resolved against the scenario first, then the live
   * plan, then the base, so a removed row still groups under its project. Null
   * for Team, settings and rate items.
   */
  readonly projectId: ID | null;
}

export interface ScenarioDiff {
  /** Every change, clean, same and conflicting, in a stable order. */
  readonly changes: readonly ItemChange[];
  readonly clean: readonly ItemChange[];
  readonly conflicts: readonly ItemChange[];
}

// ---------------------------------------------------------------------------
// The keyed view of a plan.
// ---------------------------------------------------------------------------

type AnyRecord = Readonly<Record<string, unknown>>;

/** One collection, keyed: the item map, the key order, and how to rebuild it. */
interface Keyed {
  readonly kind: ItemKind;
  /** item key -> value (a record, or a scalar for cells). */
  readonly items: ReadonlyMap<string, unknown>;
  /** The keys in the plan's own order. */
  readonly order: readonly string[];
  /** Records merge per field; scalars (cells, presence) as one value. */
  readonly record: boolean;
}

const cellKey = (a: string, b: string) => `${a}@${b}`;

function keyed<T>(
  kind: ItemKind,
  rows: readonly T[],
  key: (row: T) => string,
  value: (row: T) => unknown = (row) => row,
  record = true,
): Keyed {
  const items = new Map<string, unknown>();
  const order: string[] = [];
  for (const row of rows) {
    const v = value(row);
    // A sparse cell at 0 is no cell at all: absent, not present-and-undefined.
    if (v === undefined) continue;
    const k = key(row);
    if (!items.has(k)) order.push(k);
    items.set(k, v);
  }
  return { kind, items, order, record };
}

/**
 * The collections of a plan as keyed item maps, in the order changes are
 * reported: projects and their quotations first, then the team, then settings.
 */
function keyedPlan(s: AppState): Keyed[] {
  // A cell holding 0 FTE is the same as no cell (both collections are sparse).
  const fte = (c: { fte: number }) => (c.fte > 0 ? c.fte : undefined);
  return [
    keyed('project', s.projects, (p: Project) => p.id),
    keyed('row', s.estimateRows, (r: EstimateRow) => r.id),
    keyed('estimate', s.estimates, (e: Estimate) => cellKey(e.rowId, e.monthKey), fte, false),
    keyed('resource', s.resources, (r: Resource) => r.id),
    keyed(
      'allocation',
      s.allocations,
      (a: Allocation) => cellKey(a.resourceId, a.weekKey),
      fte,
      false,
    ),
    keyed(
      'roster',
      s.resourceQuarters,
      (m: ResourceQuarter) => cellKey(m.resourceId, m.quarterKey),
      () => true,
      false,
    ),
    keyed('sow', s.sows, (w: Sow) => w.code),
    keyed('skill', s.skillProfiles, (k: SkillProfile) => k.id),
    keyed('name', s.projectNames, (n: ProjectName) => n.id),
    keyed(
      'days',
      s.businessDayOverrides,
      (d: BusinessDayOverride) => d.monthKey,
      (d) => d.businessDays,
      false,
    ),
    keyed(
      'rate',
      Object.keys(s.rateConfig).sort(),
      (k) => k,
      (k) => s.rateConfig[k as keyof RateConfig],
      false,
    ),
    keyed(
      'period',
      [s.period],
      () => 'period',
      (p) => p,
      false,
    ),
  ];
}

// ---------------------------------------------------------------------------
// The diff.
// ---------------------------------------------------------------------------

function isRecordValue(v: unknown): v is AnyRecord {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** The three-way status of one value, or null when the scenario did not change it. */
function statusOf(b: unknown, s: unknown, l: unknown): ChangeStatus | null {
  if (sameValue(b, s)) return null;
  if (sameValue(b, l)) return 'clean';
  if (sameValue(s, l)) return 'same';
  return 'conflict';
}

/** Which project an item belongs to, read from the first plan that still has it. */
function projectResolver(plans: readonly AppState[]): (kind: ItemKind, key: string) => ID | null {
  const rowProject = new Map<string, ID>();
  // Later plans first, so the earliest plan (the scenario) wins on overwrite.
  for (const p of [...plans].reverse()) {
    for (const r of p.estimateRows) rowProject.set(r.id, r.projectId);
  }
  return (kind, key) => {
    if (kind === 'project') return key;
    if (kind === 'row') return rowProject.get(key) ?? null;
    if (kind === 'estimate') return rowProject.get(key.slice(0, key.indexOf('@'))) ?? null;
    return null;
  };
}

/**
 * Every change the scenario makes against the live plan, three ways.
 *
 * Pure and total: any three snapshots produce a diff. Applying it is
 * `mergeScenario`; whether the result is storable is `mergeProblems`.
 */
export function threeWayDiff(base: AppState, scenario: AppState, live: AppState): ScenarioDiff {
  const [bs, ss, ls] = [keyedPlan(base), keyedPlan(scenario), keyedPlan(live)];
  const projectOf = projectResolver([scenario, live, base]);
  const changes: ItemChange[] = [];

  ss.forEach((sk, i) => {
    const bk = bs[i]!;
    const lk = ls[i]!;
    const { kind } = sk;
    // Every key any side has, in scenario order, then base, then live.
    const keys = [...new Set([...sk.order, ...bk.order, ...lk.order])];
    for (const key of keys) {
      const b = bk.items.get(key);
      const s = sk.items.get(key);
      const l = lk.items.get(key);
      const whole = statusOf(b, s, l);
      if (whole === null) continue;
      const projectId = projectOf(kind, key);
      const push = (
        field: string | null,
        status: ChangeStatus,
        vb: unknown,
        vs: unknown,
        vl: unknown,
      ) =>
        changes.push({
          id: field === null ? `${kind}:${key}` : `${kind}:${key}#${field}`,
          kind,
          key,
          field,
          status,
          base: vb,
          scenario: vs,
          live: vl,
          projectId,
        });

      // An edit of a record that every side still holds: field by field.
      if (sk.record && isRecordValue(b) && isRecordValue(s) && isRecordValue(l)) {
        const fields = [...new Set([...Object.keys(s), ...Object.keys(b), ...Object.keys(l)])];
        for (const f of fields) {
          const fs = statusOf(b[f], s[f], l[f]);
          if (fs !== null) push(f, fs, b[f], s[f], l[f]);
        }
        continue;
      }
      // An addition, a removal, or a scalar: the item as a whole.
      push(null, whole, b, s, l);
    }
  });

  return {
    changes,
    clean: changes.filter((c) => c.status === 'clean'),
    conflicts: changes.filter((c) => c.status === 'conflict'),
  };
}

// ---------------------------------------------------------------------------
// The merge.
// ---------------------------------------------------------------------------

/**
 * Put the live keys in order with the scenario's additions: the live order is
 * kept, and a key only the merge adds goes after its nearest predecessor in
 * the scenario's order that is still present (or first, when it has none).
 */
function mergedOrder(
  liveOrder: readonly string[],
  scenarioOrder: readonly string[],
  present: ReadonlySet<string>,
): string[] {
  const out = liveOrder.filter((k) => present.has(k));
  const placed = new Set(out);
  for (let i = 0; i < scenarioOrder.length; i++) {
    const k = scenarioOrder[i]!;
    if (placed.has(k) || !present.has(k)) continue;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const idx = out.indexOf(scenarioOrder[j]!);
      if (idx !== -1) {
        at = idx + 1;
        break;
      }
    }
    out.splice(at, 0, k);
    placed.add(k);
  }
  return out;
}

/** Ids of conflicts the person chose to resolve with the scenario's value. */
export type Resolutions = ReadonlySet<string>;

/**
 * The live plan with the scenario's clean changes applied, and its conflicts
 * applied only where `useScenario` names them. Everything the scenario did not
 * change is the live plan's, untouched -- including `schemaVersion`, `meta`
 * and the Delivery Monitor fields. `estimateMonths` is re-derived and
 * `planLinks` are pruned to the projects that remain, as the store's
 * `withProjects` does.
 *
 * Returns the live plan ITSELF when nothing applies, so a no-op apply is no
 * change to the store either.
 */
export function mergeScenario(
  base: AppState,
  scenario: AppState,
  live: AppState,
  useScenario: Resolutions = new Set(),
  diff: ScenarioDiff = threeWayDiff(base, scenario, live),
): AppState {
  const taken = diff.changes.filter(
    (c) => c.status === 'clean' || (c.status === 'conflict' && useScenario.has(c.id)),
  );
  if (taken.length === 0) return live;

  const ls = keyedPlan(live);
  const ss = keyedPlan(scenario);
  const merged = new Map<ItemKind, Map<string, unknown>>();
  ls.forEach((k) => merged.set(k.kind, new Map(k.items)));

  for (const c of taken) {
    const items = merged.get(c.kind)!;
    if (c.field === null) {
      if (c.scenario === undefined) items.delete(c.key);
      else items.set(c.key, c.scenario);
      continue;
    }
    const current = items.get(c.key);
    // A field change exists only where all three sides hold the record, so the
    // live record is there; it is copied, never mutated.
    const next: Record<string, unknown> = { ...(current as AnyRecord) };
    if (c.scenario === undefined) delete next[c.field];
    else next[c.field] = c.scenario;
    items.set(c.key, next);
  }

  const rebuild = (kind: ItemKind): Array<[string, unknown]> => {
    const lk = ls.find((k) => k.kind === kind)!;
    const sk = ss.find((k) => k.kind === kind)!;
    const items = merged.get(kind)!;
    const order = mergedOrder(lk.order, sk.order, new Set(items.keys()));
    return order.map((k) => [k, items.get(k)]);
  };
  const records = <T>(kind: ItemKind) => rebuild(kind).map(([, v]) => v as T);
  const split = (k: string) => {
    const at = k.lastIndexOf('@');
    return [k.slice(0, at), k.slice(at + 1)] as const;
  };

  const projects = records<Project>('project');
  const rateEntries = rebuild('rate');
  const period = (merged.get('period')!.get('period') ?? live.period) as AppState['period'];
  const projectIds = new Set(projects.map((p) => p.id));
  const planLinks = live.planLinks.filter((l) => projectIds.has(l.projectId));

  return {
    ...live,
    projects,
    estimateRows: records<EstimateRow>('row'),
    estimates: rebuild('estimate').map(([k, fte]) => {
      const [rowId, monthKey] = split(k);
      return { rowId, monthKey, fte: fte as number };
    }),
    resources: records<Resource>('resource'),
    allocations: rebuild('allocation').map(([k, fte]) => {
      const [resourceId, weekKey] = split(k);
      return { resourceId, weekKey, fte: fte as number };
    }),
    resourceQuarters: rebuild('roster').map(([k]) => {
      const [resourceId, quarterKey] = split(k);
      return { resourceId, quarterKey };
    }),
    sows: records<Sow>('sow'),
    skillProfiles: records<SkillProfile>('skill'),
    projectNames: records<ProjectName>('name'),
    businessDayOverrides: rebuild('days').map(([monthKey, businessDays]) => ({
      monthKey,
      businessDays: businessDays as number,
    })),
    rateConfig: { ...live.rateConfig, ...Object.fromEntries(rateEntries) } as RateConfig,
    period,
    estimateMonths: unionEstimateMonths(projects, period),
    planLinks: planLinks.length === live.planLinks.length ? live.planLinks : planLinks,
  };
}

// ---------------------------------------------------------------------------
// Whether the merged plan can be stored.
// ---------------------------------------------------------------------------

/**
 * Why a merged plan cannot be stored, or an empty list. The app's own
 * validator (`validateAppState`, which every import passes) plus the rules the
 * database enforces and the validator does not: every reference resolves
 * (db/schema.sql's foreign keys), and every allocation's person is on that
 * quarter's roster (the invariant src/state/slices/capacity.ts keeps on write).
 *
 * Each message names an item key, never a value, so it can sit next to the
 * conflict that caused it.
 */
export function mergeProblems(state: AppState): string[] {
  const problems = [...validateAppState(state).errors];
  const has = <T>(rows: readonly T[], key: (r: T) => string) => new Set(rows.map(key));
  const skills = has(state.skillProfiles, (s) => s.id);
  const resources = has(state.resources, (r) => r.id);
  const projects = has(state.projects, (p) => p.id);
  const rows = has(state.estimateRows, (r) => r.id);
  const sows = has(state.sows, (s) => s.code);
  const roster = has(state.resourceQuarters, (m) => cellKey(m.resourceId, m.quarterKey));

  for (const r of state.resources) {
    if (!skills.has(r.skillProfileId))
      problems.push(`resource:${r.id} names a skill profile that is gone`);
  }
  for (const m of state.resourceQuarters) {
    if (!resources.has(m.resourceId))
      problems.push(`roster:${cellKey(m.resourceId, m.quarterKey)} names a person who is gone`);
  }
  for (const a of state.allocations) {
    const k = cellKey(a.resourceId, a.weekKey);
    if (!resources.has(a.resourceId)) problems.push(`allocation:${k} names a person who is gone`);
    else if (!roster.has(cellKey(a.resourceId, quarterKeyOf(a.weekKey.slice(0, 7) as MonthKey))))
      problems.push(`allocation:${k} is for a quarter the person is not on the roster for`);
  }
  for (const p of state.projects) {
    for (const [q, code] of Object.entries(p.woByQuarter)) {
      if (!sows.has(code))
        problems.push(`project:${p.id} assigns ${q} to a Work Order that is gone`);
    }
    if (p.creditWo !== null && p.creditWo !== undefined && !sows.has(p.creditWo))
      problems.push(`project:${p.id} credits a Work Order that is gone`);
  }
  for (const r of state.estimateRows) {
    if (!projects.has(r.projectId)) problems.push(`row:${r.id} belongs to a project that is gone`);
    if (!skills.has(r.skillProfileId))
      problems.push(`row:${r.id} names a skill profile that is gone`);
  }
  for (const e of state.estimates) {
    if (!rows.has(e.rowId))
      problems.push(`estimate:${cellKey(e.rowId, e.monthKey)} belongs to a row that is gone`);
  }
  return problems;
}
