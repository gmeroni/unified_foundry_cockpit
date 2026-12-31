/**
 * Which pages a change to the Financials snapshot belongs to.
 *
 * WHY THIS EXISTS. A PUT to /api/state carries the whole AppState, and nothing
 * in it says which page sent it: autosave runs from the shared cockpit layout,
 * the store survives client navigation, and a retry can go out from any page.
 * So "may this person save this?" cannot be answered from the request. It is
 * answered from the CHANGE: compare what is stored with what arrived, say which
 * pages own each difference, and check those against the person's grants.
 *
 * TWO CALLERS, ONE RULE. db/api.ts runs it against the stored snapshot before
 * a write, and that is the check that decides. The store runs it before
 * committing an edit (src/state/writeScope.ts), so a person who may only view a
 * page cannot build up a local change every later save would be refused for.
 *
 * WHO OWNS WHAT, from every store action and the page that calls it:
 *   Team                 resources, allocations, resourceQuarters
 *   Quotations    projects, estimateRows, estimates (estimateMonths derived)
 *   Contracting          a SOW's overrideValue, and nothing else
 *   Financials settings  skillProfiles, sows, rateConfig, businessDayOverrides,
 *                        projectNames, period, schemaVersion, meta
 *   Delivery Monitor     planLinks (parked with planning; read-only on the Monitor)
 *   Roadmap              nothing: it has no store action
 *   nobody               tagRules, deliveryConfig, burnArchive. The Monitor writes
 *                        them through /api/monitor since A3 and a snapshot save
 *                        does not store them (db/snapshot.ts MONITOR_TABLES), so a
 *                        tab's stale copy is no change at all, not a refused one.
 * Two cross-page effects are allowed rather than refused, because the store
 * does them for the user: renaming a standard project name on Financials
 * settings renames the projects that carry it, and removing a project prunes
 * its plan links. `estimateMonths` is a cache of the project horizons, so a
 * value equal to their union is no change of its own. `meta.updatedAt` moves on
 * every edit and belongs to nobody.
 *
 * NULL AND ABSENT COMPARE EQUAL, and key order does not matter. The stored side
 * is rebuilt from rows (db/snapshot.ts) and the arriving side is whatever the
 * browser kept, so an optional field can be `null` on one and missing on the
 * other with nothing changed. A false difference would refuse a save the person
 * may make; db/pageOwnership.test.ts writes the seed through the real store and
 * asserts reading it back changes nothing.
 *
 * PORTABLE: relative imports with extensions and nothing from the store, so
 * db/api.ts can load it under bare node.
 */

import type { AppState } from '../domain/types.ts';
import { PAGE_LABEL, pageAtLeast, type PageGrants, type PageId } from '../domain/pages.ts';
import { unionEstimateMonths } from './slices/shared.ts';

/** One difference, and the pages any one of which may make it. */
export interface ChangeUnit {
  /** What changed, in words a person can act on. */
  readonly what: string;
  /** Edit on ANY of these pages permits it. */
  readonly pages: readonly PageId[];
}

/** The canonical text of a value: sorted keys, null and undefined dropped. */
function canon(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (v === null) return undefined;
    if (typeof v !== 'object' || Array.isArray(v)) return v;
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(v as object).sort()) {
      const item = (v as Record<string, unknown>)[k];
      if (item !== null && item !== undefined) sorted[k] = item;
    }
    return sorted;
  });
}

function same(a: unknown, b: unknown): boolean {
  return a === b || canon(a) === canon(b);
}

/** Equal as a set: for the sparse tables, whose order means nothing. */
function sameSet(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  const left = a.map(canon).sort();
  const right = b.map(canon).sort();
  return left.every((x, i) => x === right[i]);
}

function byKey<T>(rows: readonly T[], key: (row: T) => string): Map<string, T> {
  return new Map(rows.map((r) => [key(r), r]));
}

/** The keys in order, as one string: a reorder, an addition and a removal all change it. */
function keyOrder<T>(rows: readonly T[], key: (row: T) => string): string {
  return rows.map(key).join('\n');
}

function without<T extends object>(row: T, key: keyof T): Omit<T, typeof key> {
  return Object.fromEntries(Object.entries(row).filter(([k]) => k !== key)) as Omit<T, typeof key>;
}

const TEAM: readonly PageId[] = ['team'];
const ESTIMATES: readonly PageId[] = ['estimates'];
const SETTINGS: readonly PageId[] = ['financials_settings'];
const MONITOR: readonly PageId[] = ['delivery_monitor'];

/**
 * How each top-level field is compared. A `Record` over `keyof AppState`, so a
 * field added to the snapshot without deciding who owns it does not compile.
 */
type FieldRule = (prev: AppState, next: AppState) => ChangeUnit[];

const ordered =
  (field: keyof AppState, what: string, pages: readonly PageId[]): FieldRule =>
  (prev, next) =>
    same(prev[field], next[field]) ? [] : [{ what, pages }];

const unordered =
  (
    field: {
      [K in keyof AppState]: AppState[K] extends readonly unknown[] ? K : never;
    }[keyof AppState],
    what: string,
    pages: readonly PageId[],
  ): FieldRule =>
  (prev, next) =>
    sameSet(prev[field], next[field]) ? [] : [{ what, pages }];

const RULES: Record<keyof AppState, FieldRule> = {
  schemaVersion: ordered('schemaVersion', 'the dataset version', SETTINGS),
  period: ordered('period', 'the default quarter', SETTINGS),
  meta: (prev, next) =>
    same(without(prev.meta, 'updatedAt'), without(next.meta, 'updatedAt'))
      ? []
      : [{ what: 'the dataset details', pages: SETTINGS }],

  resources: ordered('resources', 'the team roster', TEAM),
  allocations: unordered('allocations', 'team allocations', TEAM),
  resourceQuarters: unordered('resourceQuarters', 'the team roster', TEAM),

  projects: (prev, next) => {
    if (prev.projects === next.projects) return [];
    const units: ChangeUnit[] = [];
    const id = (p: { id: string }) => p.id;
    const before = byKey(prev.projects, id);
    const after = byKey(next.projects, id);
    if (keyOrder(prev.projects, id) !== keyOrder(next.projects, id)) {
      units.push({ what: 'the project list', pages: ESTIMATES });
    }
    let renamed = false;
    let edited = false;
    for (const [id, now] of after) {
      const was = before.get(id);
      if (was === undefined) continue;
      if (was.name !== now.name) renamed = true;
      if (!same(without(was, 'name'), without(now, 'name'))) edited = true;
    }
    if (edited) units.push({ what: 'quotations', pages: ESTIMATES });
    // A rename of a standard name (Financials settings) renames its projects.
    if (renamed) units.push({ what: 'project names', pages: ['estimates', 'financials_settings'] });
    return units;
  },
  estimateRows: ordered('estimateRows', 'quotations', ESTIMATES),
  estimates: unordered('estimates', 'quotations', ESTIMATES),
  estimateMonths: (prev, next) =>
    same(prev.estimateMonths, next.estimateMonths) ||
    same(next.estimateMonths, unionEstimateMonths(next.projects, next.period))
      ? []
      : [{ what: 'the estimate horizon', pages: ESTIMATES }],

  sows: (prev, next) => {
    if (prev.sows === next.sows) return [];
    const units: ChangeUnit[] = [];
    const code = (s: { code: string }) => s.code;
    const before = byKey(prev.sows, code);
    if (keyOrder(prev.sows, code) !== keyOrder(next.sows, code)) {
      units.push({ what: 'the SOW list', pages: SETTINGS });
    }
    let details = false;
    let value = false;
    for (const now of next.sows) {
      const was = before.get(now.code);
      if (was === undefined) continue;
      if (!same(was.overrideValue, now.overrideValue)) value = true;
      if (!same(without(was, 'overrideValue'), without(now, 'overrideValue'))) details = true;
    }
    if (details) units.push({ what: 'SOW details', pages: SETTINGS });
    if (value) units.push({ what: 'a contract value', pages: ['contracting'] });
    return units;
  },
  skillProfiles: ordered('skillProfiles', 'skill profiles', SETTINGS),
  rateConfig: ordered('rateConfig', 'the rate card', SETTINGS),
  businessDayOverrides: unordered('businessDayOverrides', 'business days', SETTINGS),
  projectNames: ordered('projectNames', 'standard project names', SETTINGS),

  planLinks: (prev, next) => {
    if (prev.planLinks === next.planLinks) return [];
    // Links to a project that no longer exists are pruned by the store when the
    // project goes; that is the project change, already counted above.
    const live = new Set(next.projects.map((p) => p.id));
    const kept = prev.planLinks.filter((l) => live.has(l.projectId));
    return sameSet(kept, next.planLinks) ? [] : [{ what: 'plan links', pages: MONITOR }];
  },
  // Not stored by a snapshot save (see the header), so never a change.
  tagRules: () => [],
  deliveryConfig: () => [],
  burnArchive: () => [],
};

/**
 * The pages that own something a snapshot save can change. Roadmap owns
 * nothing, so edit on it would not widen anything. Delivery Monitor is not here
 * since A3: its settings go through /api/monitor, and the plan links it owns are
 * parked and cannot be edited from its page.
 */
export const SNAPSHOT_OWNERS: readonly PageId[] = [
  'team',
  'estimates',
  'contracting',
  'financials_settings',
];

/**
 * Every page a snapshot difference can name: the owners above, plus Delivery
 * Monitor, which still owns the plan links a snapshot save writes (`planLinks`
 * in RULES). Wider than `SNAPSHOT_OWNERS` on purpose: that list answers "may
 * this person save at all", this one "may the diff be skipped".
 */
export const DIFFED_PAGES: readonly PageId[] = [...SNAPSHOT_OWNERS, 'delivery_monitor'];

/**
 * Edit on every page a difference can name: nothing this person sends can be
 * out of scope, so skip the diff. Over `DIFFED_PAGES`, not `SNAPSHOT_OWNERS`:
 * a person with edit on the four Financials owners but not on Delivery Monitor
 * goes through the diff, which refuses a change to the plan links.
 */
export function editsEverySnapshotPage(grants: PageGrants): boolean {
  return DIFFED_PAGES.every((p) => pageAtLeast(grants[p], 'edit'));
}

/** Edit on at least one owner: the least a PUT to /api/state needs to be worth reading. */
export function editsAnySnapshotPage(grants: PageGrants): boolean {
  return SNAPSHOT_OWNERS.some((p) => pageAtLeast(grants[p], 'edit'));
}

/** Every difference between two snapshots, with the pages that may make it. */
export function changeUnits(prev: AppState, next: AppState): ChangeUnit[] {
  if (prev === next) return [];
  const units: ChangeUnit[] = [];
  for (const rule of Object.values(RULES)) units.push(...rule(prev, next));
  return units;
}

/** The units this person may not make: edit on none of the unit's pages. */
export function refusedUnits(units: readonly ChangeUnit[], grants: PageGrants): ChangeUnit[] {
  return units.filter((u) => !u.pages.some((p) => pageAtLeast(grants[p], 'edit')));
}

/**
 * The sentence a refused change carries: what it touched, and the page whose
 * edit access it needs. Names only things the person can already see.
 */
export function refusalSentence(
  refused: readonly ChangeUnit[],
  outcome = 'Nothing was saved.',
): string {
  const first = refused[0];
  if (first === undefined) return '';
  const pages = [...new Set(refused.flatMap((u) => u.pages.slice(0, 1)))].map((p) => PAGE_LABEL[p]);
  const list =
    pages.length === 1 ? pages[0] : `${pages.slice(0, -1).join(', ')} and ${pages.at(-1)}`;
  return (
    `This change edits ${first.what}, which needs edit access on ${list}. ` +
    `${outcome} Ask an administrator if you need it.`
  );
}
