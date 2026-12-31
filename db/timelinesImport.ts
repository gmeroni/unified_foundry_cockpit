// One-off importer: the planning tool's `projects.json` (UF_Projects) into the
// Timelines tables (db/migrations/0011_timelines.sql).
//
// THREE STAGES, KEPT APART ON PURPOSE. `parseUfExport` decides whether a file is
// the live export at all. `planImport` is PURE: it turns the file into rows, ids
// still symbolic, and every judgement call (a warning, a drop, a promotion) is
// made there, so it can be unit-tested and printed in a dry run without a
// database. `executeImport` only writes a plan, in ONE transaction, and knows
// nothing about the source format. A dry run is the same code path as a real run
// followed by a rollback, so the report can never describe a run that was not
// the one performed.
//
// NEVER "FIX" DATA. In-progress at 0%, ranged milestones, weekend dates and
// duplicate names are kept as they are. Where the target schema forbids the
// source value (a reversed date range, a dependency cycle, a task number used
// twice) the value is normalised and a WARNING says so: the importer repairs
// only what a constraint would otherwise refuse, and reports every repair.
//
// PEOPLE ARE NAMES. The source keys owners by display name, so a name is
// resolved by exact trimmed match. A name no owner record carries creates an
// INACTIVE person (the plan still names them) with a warning. Email is not
// written here (tl_person stores no addresses): `--emails-only` runs the
// top-up in db/personEmail.ts into its own table, migration 0013. Colour is not
// carried over (colours repeat in the source, so they were never an identity).
//
// POSITIONS ARE (index + 1) * 1000, 1-based, so the first sibling has room above
// it for an insert without renumbering anybody.
//
// PORTABLE: runs under bare `node` (relative `.ts` imports, no enums, no
// parameter properties), like everything under db/. The effort scale is
// therefore a local copy of EFFORT_TENTHS_SCALE; the test pins them equal.

import { randomUUID } from 'node:crypto';
import type { PgConnection, PgDatabase } from './pg.ts';

// ---------------------------------------------------------------------------
// Vocabulary
// ---------------------------------------------------------------------------

export type RowStatus = 'not-started' | 'in-progress' | 'done' | 'on-hold';
export type DependencyType = 'FS' | 'SS' | 'FF' | 'SF';
export type RowLevel = 1 | 2 | 3;

/** The stale embedded HTML copy had 11 projects; the live export has 16. */
export const MIN_PROJECTS = 16;

/** Copy of EFFORT_TENTHS_SCALE (src/domain/timelines.ts); db/ may not import src/. */
export const EFFORT_SCALE: readonly number[] = [
  0,
  5,
  ...Array.from({ length: 30 }, (_, i) => (i + 1) * 10),
];

const STATUS_MAP: Readonly<Record<string, RowStatus>> = {
  'Da avviare': 'not-started',
  'In corso': 'in-progress',
  Completato: 'done',
  'On hold': 'on-hold',
  'Da iniziare': 'not-started',
  Bloccato: 'on-hold',
};

const DEP_TYPES: readonly string[] = ['FS', 'SS', 'FF', 'SF'];
const GENERAL_GROUP_NAME = 'General';

// ---------------------------------------------------------------------------
// Parse
// ---------------------------------------------------------------------------

/** The export, checked only for the shape this importer relies on. */
export interface UfExport {
  projects: unknown[];
  [key: string]: unknown;
}

export type ParseResult = { ok: true; data: UfExport } | { ok: false; errors: string[] };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Accept the live export, refuse the stale one.
 *
 * THE STALE COPY IS A REAL HAZARD, not a hypothetical: the planning tool embeds
 * an old copy of its data in its own HTML, with 11 projects and none of
 * `changeLog`, `budgetGroups` or `owners` as they are today. Importing it would
 * look like success and load a plan from a month ago. `force` waives only the
 * "is this the live export" checks; a file that is not shaped like an export at
 * all is refused regardless.
 */
export function parseUfExport(json: unknown, opts: { force?: boolean } = {}): ParseResult {
  const errors: string[] = [];
  if (!isRecord(json)) return { ok: false, errors: ['The file is not a JSON object.'] };
  if (!Array.isArray(json.projects)) {
    return { ok: false, errors: ['The file has no `projects` array, so it is not a UF export.'] };
  }
  json.projects.forEach((p, i) => {
    if (!isRecord(p)) errors.push(`projects[${i}] is not an object.`);
    else if (!Array.isArray(p.tasks)) errors.push(`projects[${i}] has no \`tasks\` array.`);
  });
  if (errors.length > 0) return { ok: false, errors };

  if (opts.force !== true) {
    for (const key of ['owners', 'changeLog', 'budgetGroups']) {
      if (!(key in json)) {
        errors.push(
          `The file has no \`${key}\` key. The stale copy embedded in the planning tool's HTML ` +
            'lacks it; use data/projects.json, or pass force if this is intended.',
        );
      }
    }
    if (json.projects.length < MIN_PROJECTS) {
      errors.push(
        `The file has ${json.projects.length} projects; the live export has at least ` +
          `${MIN_PROJECTS}. It is probably the stale embedded copy (pass force to import it anyway).`,
      );
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, data: json as UfExport };
}

// ---------------------------------------------------------------------------
// Plan types
// ---------------------------------------------------------------------------

export interface PlanWarning {
  /** A stable category, so a report can count them without reading names. */
  code: string;
  message: string;
}

export interface PlanPerson {
  /** lower(name): the upsert key and the symbolic id rows refer to. */
  key: string;
  name: string;
  fullName: string | null;
  areaKey: string | null;
  role: string | null;
  kind: 'member' | 'vendor';
  active: boolean;
  legacyName: string;
}

export interface PlanArea {
  key: string;
  name: string;
  position: number;
}

export interface PlanBudgetGroup {
  key: string;
  name: string;
  plannedMdTenths: number | null;
}

export interface PlanRow {
  key: string;
  parentKey: string | null;
  level: RowLevel;
  position: number;
  num: number;
  name: string;
  ownerKey: string | null;
  coOwnerKey: string | null;
  status: RowStatus;
  statusOverride: RowStatus | null;
  startDate: string | null;
  endDate: string | null;
  pct: number;
  effortTenths: number | null;
  milestone: boolean;
  tags: string;
  adoId: number | null;
  adoSnapshot: string | null;
  legacyId: string | null;
}

export interface PlanDependency {
  predKey: string;
  succKey: string;
  type: DependencyType;
  lagDays: number;
}

export interface PlanBoard {
  legacyId: string;
  name: string;
  leadKey: string | null;
  plannedMdTenths: number | null;
  budgetGroupKey: string | null;
  adoFeatureId: number | null;
  adoAreaPath: string | null;
  position: number;
  rows: PlanRow[];
  dependencies: PlanDependency[];
}

export interface NotImported {
  key: string;
  count: number;
}

export interface ImportPlan {
  people: PlanPerson[];
  areas: PlanArea[];
  budgetGroups: PlanBudgetGroup[];
  boards: PlanBoard[];
  warnings: PlanWarning[];
  notImported: NotImported[];
}

// ---------------------------------------------------------------------------
// Plan helpers
// ---------------------------------------------------------------------------

const lower = (s: string): string => s.toLowerCase();

function trimmedString(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function isIsoDate(v: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m === null) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return (
    d.getUTCFullYear() === Number(m[1]) &&
    d.getUTCMonth() === Number(m[2]) - 1 &&
    d.getUTCDate() === Number(m[3])
  );
}

/** Nearest scale value; a tie goes to the lower one. */
function nearestScale(tenths: number): number {
  let best = EFFORT_SCALE[0]!;
  for (const v of EFFORT_SCALE) {
    if (Math.abs(v - tenths) < Math.abs(best - tenths)) best = v;
  }
  return best;
}

function mapStatus(raw: unknown): RowStatus | null {
  return typeof raw === 'string' && Object.hasOwn(STATUS_MAP, raw.trim())
    ? STATUS_MAP[raw.trim()]!
    : null;
}

/** Split on `;`, trim, drop empties, de-duplicate ignoring case, re-join with `;`. */
export function normaliseTags(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(';')) {
    const tag = part.trim();
    if (tag === '' || seen.has(lower(tag))) continue;
    seen.add(lower(tag));
    out.push(tag);
  }
  return out.join(';');
}

interface PlanContext {
  warnings: PlanWarning[];
  people: Map<string, PlanPerson>;
  areas: Map<string, PlanArea>;
}

function warn(ctx: PlanContext, code: string, message: string): void {
  ctx.warnings.push({ code, message });
}

/** The person a source name refers to; an unknown name creates an inactive one. */
function personKeyFor(ctx: PlanContext, raw: unknown, where: string): string | null {
  const name = trimmedString(raw);
  if (name === '') return null;
  const key = lower(name);
  const known = ctx.people.get(key);
  if (known !== undefined) {
    if (known.name !== name) {
      warn(ctx, 'owner-case-mismatch', `${where}: "${name}" matched person "${known.name}".`);
    }
    return key;
  }
  ctx.people.set(key, {
    key,
    name,
    fullName: null,
    areaKey: null,
    role: null,
    kind: 'member',
    active: false,
    legacyName: name,
  });
  warn(
    ctx,
    'unknown-owner',
    `${where}: "${name}" is not in owners; created as an inactive person.`,
  );
  return key;
}

// ---------------------------------------------------------------------------
// Plan: one board
// ---------------------------------------------------------------------------

interface RawDep {
  pred: string;
  type: DependencyType;
  lag: number;
  legacy: boolean;
}

function planBoard(
  ctx: PlanContext,
  project: Record<string, unknown>,
  index: number,
  budgetByLegacyId: Map<string, string>,
): PlanBoard {
  const legacyId = trimmedString(project.id) || `index-${index}`;
  let name = trimmedString(project.name);
  const tag = `board ${index + 1}`;
  if (name === '') {
    name = `Untitled board ${index + 1}`;
    warn(ctx, 'board-unnamed', `${tag}: has no name; called "${name}".`);
  }
  if (name.length > 255) {
    name = name.slice(0, 255).trim();
    warn(ctx, 'board-name-truncated', `${tag}: name cut to 255 characters.`);
  }
  const where = `${tag} "${name}"`;

  const md = typeof project.md === 'number' && Number.isFinite(project.md) ? project.md : null;
  let plannedMdTenths: number | null = null;
  if (md !== null) {
    if (md < 0)
      warn(ctx, 'board-md-negative', `${where}: planned man-days ${md} is negative; dropped.`);
    else plannedMdTenths = Math.round(md * 10);
  }

  const bg = trimmedString(project.bg);
  let budgetGroupKey: string | null = null;
  if (bg !== '') {
    budgetGroupKey = budgetByLegacyId.get(bg) ?? null;
    if (budgetGroupKey === null) {
      warn(ctx, 'unknown-budget-group', `${where}: budget group "${bg}" does not exist; dropped.`);
    }
  }

  const ado = isRecord(project.ado) ? project.ado : null;
  let adoFeatureId: number | null = null;
  if (ado !== null && ado.id !== undefined && ado.id !== null && ado.id !== '') {
    const id = Number(ado.id);
    if (Number.isInteger(id) && id > 0) adoFeatureId = id;
    else
      warn(ctx, 'ado-id-invalid', `${where}: ADO feature id is not a positive integer; dropped.`);
  }

  const board: PlanBoard = {
    legacyId,
    name,
    leadKey: personKeyFor(ctx, project.lead, `${where} lead`),
    plannedMdTenths,
    budgetGroupKey,
    adoFeatureId,
    adoAreaPath: trimmedString(project.areaPath) || trimmedString(project.areaSub) || null,
    position: (index + 1) * 1000,
    rows: [],
    dependencies: [],
  };

  const tasks = (project.tasks as unknown[]).filter((t): t is Record<string, unknown> => {
    if (isRecord(t)) return true;
    warn(ctx, 'row-not-object', `${where}: a task entry is not an object; skipped.`);
    return false;
  });

  // ---- rows and hierarchy -------------------------------------------------
  const rows: PlanRow[] = [];
  const sourceOf = new Map<string, Record<string, unknown>>();
  const childCount = new Map<string, number>();
  let general: PlanRow | null = null;
  let lastL1: PlanRow | null = null;
  let lastL2: PlanRow | null = null;

  const nextPosition = (parentKey: string | null): number => {
    const k = parentKey ?? '';
    const n = (childCount.get(k) ?? 0) + 1;
    childCount.set(k, n);
    return n * 1000;
  };

  const blankRow = (
    key: string,
    level: RowLevel,
    parentKey: string | null,
    rowName: string,
  ): PlanRow => ({
    key,
    parentKey,
    level,
    position: nextPosition(parentKey),
    num: 0,
    name: rowName,
    ownerKey: null,
    coOwnerKey: null,
    status: 'not-started',
    statusOverride: null,
    startDate: null,
    endDate: null,
    pct: 0,
    effortTenths: null,
    milestone: false,
    tags: '',
    adoId: null,
    adoSnapshot: null,
    legacyId: null,
  });

  const seenLegacy = new Set<string>();
  /** ADO id -> the row tag that kept it: one live row per work item (migration 0019). */
  const seenAdo = new Map<number, string>();
  tasks.forEach((t, ti) => {
    const rowTag = `${where} row ${ti + 1}`;
    const rawLevel =
      t.level === null || t.level === undefined || t.level === '' ? NaN : Number(t.level);
    let level = Math.round(rawLevel);
    let promoted = false;
    if (!Number.isFinite(level)) {
      level = 2;
      warn(ctx, 'level-invalid', `${rowTag}: has no valid level; treated as level 2.`);
    }
    const clamped = Math.min(3, Math.max(1, level));
    if (clamped !== level) {
      warn(ctx, 'level-clamped', `${rowTag}: level ${level} became ${clamped}.`);
    }
    level = clamped;

    let parent: PlanRow | null;
    if (level === 1) {
      parent = null;
    } else {
      if (lastL1 === null) {
        if (general === null) {
          general = blankRow(`${index}.general`, 1, null, GENERAL_GROUP_NAME);
          rows.push(general);
          warn(
            ctx,
            'row-before-first-group',
            `${where}: rows before the first group were put in a created "${GENERAL_GROUP_NAME}" group.`,
          );
        }
        lastL1 = general;
      }
      if (level === 2) {
        parent = lastL1;
      } else if (lastL2 !== null) {
        parent = lastL2;
      } else {
        level = 2;
        promoted = true;
        parent = lastL1;
        warn(
          ctx,
          'level-3-promoted',
          `${rowTag} "${trimmedString(t.name)}": a sub-item directly under a group became an item.`,
        );
      }
    }
    const lvl = level as RowLevel;

    const key = `${index}.${ti}`;
    const row = blankRow(key, lvl, parent === null ? null : parent.key, '');
    // A fresh group resets what hangs below it.
    if (lvl === 1) {
      lastL1 = row;
      lastL2 = null;
    } else if (lvl === 2) {
      if (!promoted) lastL2 = row;
    }
    // (a promoted level-3 row is deliberately NOT a parent for later level-3 rows)

    let rowName = typeof t.name === 'string' ? t.name : '';
    if (rowName.length > 255) {
      rowName = rowName.slice(0, 255);
      warn(ctx, 'row-name-truncated', `${rowTag}: name cut to 255 characters.`);
    }
    row.name = rowName;
    row.ownerKey = personKeyFor(ctx, t.owner, `${rowTag} owner`);
    row.coOwnerKey = personKeyFor(ctx, t.co, `${rowTag} co-owner`);

    const mapped = mapStatus(t.status);
    if (mapped === null) {
      row.status = 'not-started';
      warn(
        ctx,
        'status-unknown',
        `${rowTag}: status ${JSON.stringify(t.status ?? null)} is unknown; set to not-started.`,
      );
    } else {
      row.status = mapped;
    }
    if (t.cstatus !== undefined && t.cstatus !== null && t.cstatus !== '') {
      const override = mapStatus(t.cstatus);
      if (override === null) {
        warn(ctx, 'cstatus-unknown', `${rowTag}: status override is unknown; dropped.`);
      } else {
        row.statusOverride = override;
      }
    }

    let start = typeof t.start === 'string' ? t.start.trim() : '';
    let end = typeof t.end === 'string' ? t.end.trim() : '';
    if (start !== '' && !isIsoDate(start)) {
      warn(ctx, 'date-invalid', `${rowTag}: start "${start}" is not a date; dropped.`);
      start = '';
    }
    if (end !== '' && !isIsoDate(end)) {
      warn(ctx, 'date-invalid', `${rowTag}: end "${end}" is not a date; dropped.`);
      end = '';
    }
    if (start !== '' && end !== '' && start > end) {
      [start, end] = [end, start];
      warn(ctx, 'dates-reversed', `${rowTag}: start was after end; swapped.`);
    }
    row.startDate = start === '' ? null : start;
    row.endDate = end === '' ? null : end;

    const pctRaw = Number(t.pct ?? 0);
    const pct = Number.isFinite(pctRaw) ? Math.round(pctRaw) : 0;
    row.pct = Math.min(100, Math.max(0, pct));
    if (row.pct !== pctRaw && t.pct !== undefined) {
      warn(ctx, 'pct-adjusted', `${rowTag}: pct ${JSON.stringify(t.pct)} became ${row.pct}.`);
    }

    if (t.sp !== undefined && t.sp !== null && t.sp !== '') {
      const sp = Number(t.sp);
      if (!Number.isFinite(sp)) {
        warn(
          ctx,
          'effort-invalid',
          `${rowTag}: effort ${JSON.stringify(t.sp)} is not a number; dropped.`,
        );
      } else {
        const tenths = Math.round(sp * 10);
        const onScale = EFFORT_SCALE.includes(tenths);
        row.effortTenths = onScale ? tenths : nearestScale(tenths);
        if (!onScale) {
          warn(
            ctx,
            'effort-off-scale',
            `${rowTag}: effort ${sp} is off the scale; became ${row.effortTenths / 10}.`,
          );
        }
      }
    }

    row.milestone = t.ms === true;
    row.tags = normaliseTags(t.tags);
    if (row.tags.length > 2000) {
      row.tags = row.tags.slice(0, 2000).replace(/;[^;]*$/, '');
      warn(ctx, 'tags-truncated', `${rowTag}: tags cut to 2000 characters.`);
    }

    const rowAdo = isRecord(t.ado) ? t.ado : null;
    if (rowAdo !== null) {
      if (rowAdo.id !== undefined && rowAdo.id !== null && rowAdo.id !== '') {
        const id = Number(rowAdo.id);
        if (!Number.isInteger(id) || id <= 0) {
          warn(ctx, 'ado-id-invalid', `${rowTag}: ADO id is not a positive integer; dropped.`);
        } else if (seenAdo.has(id)) {
          warn(
            ctx,
            'ado-id-duplicate',
            `${rowTag}: ADO ${id} is already on ${seenAdo.get(id)}; the link was dropped here.`,
          );
        } else {
          seenAdo.set(id, rowTag);
          row.adoId = id;
        }
      }
      if (typeof rowAdo.snap === 'string') row.adoSnapshot = rowAdo.snap;
    }

    const legacy = trimmedString(t.id);
    if (legacy === '') {
      warn(ctx, 'row-id-missing', `${rowTag}: has no id; dependencies cannot refer to it.`);
    } else if (seenLegacy.has(legacy)) {
      warn(
        ctx,
        'row-id-duplicate',
        `${rowTag}: id "${legacy}" repeats; the later row keeps no legacy id.`,
      );
    } else {
      seenLegacy.add(legacy);
      row.legacyId = legacy;
    }
    sourceOf.set(key, t);
    rows.push(row);
  });

  // ---- num: preserved when valid and first, otherwise the lowest free ----------
  const taken = new Set<number>();
  const wanted = new Map<string, number>();
  for (const row of rows) {
    const src = sourceOf.get(row.key);
    const n = src === undefined ? NaN : Number(src.num);
    if (Number.isInteger(n) && n > 0 && !taken.has(n)) {
      taken.add(n);
      wanted.set(row.key, n);
    }
  }
  let free = 1;
  for (const row of rows) {
    const kept = wanted.get(row.key);
    if (kept !== undefined) {
      row.num = kept;
      continue;
    }
    while (taken.has(free)) free += 1;
    row.num = free;
    taken.add(free);
    if (sourceOf.has(row.key)) {
      warn(
        ctx,
        'num-reassigned',
        `${where} row "${row.name}": number was missing or repeated; assigned #${row.num}.`,
      );
    }
  }

  board.rows = rows;
  board.dependencies = planDependencies(ctx, where, rows, sourceOf);
  return board;
}

// ---------------------------------------------------------------------------
// Plan: dependencies (second pass, after every row exists)
// ---------------------------------------------------------------------------

function planDependencies(
  ctx: PlanContext,
  where: string,
  rows: PlanRow[],
  sourceOf: Map<string, Record<string, unknown>>,
): PlanDependency[] {
  const byLegacy = new Map<string, PlanRow>();
  const byKey = new Map<string, PlanRow>();
  for (const r of rows) {
    byKey.set(r.key, r);
    if (r.legacyId !== null) byLegacy.set(r.legacyId, r);
  }
  const isAncestor = (anc: string, of: string): boolean => {
    for (
      let k = byKey.get(of)?.parentKey ?? null;
      k !== null;
      k = byKey.get(k)?.parentKey ?? null
    ) {
      if (k === anc) return true;
    }
    return false;
  };
  const edges = new Map<string, string[]>();
  const reaches = (from: string, to: string): boolean => {
    const seen = new Set<string>();
    const stack = [from];
    while (stack.length > 0) {
      const k = stack.pop()!;
      if (k === to) return true;
      if (seen.has(k)) continue;
      seen.add(k);
      for (const next of edges.get(k) ?? []) stack.push(next);
    }
    return false;
  };

  const out: PlanDependency[] = [];
  const pairs = new Set<string>();
  for (const succ of rows) {
    const t = sourceOf.get(succ.key);
    if (t === undefined) continue;
    const meta = isRecord(t.dmeta) ? t.dmeta : {};
    const listed: RawDep[] = [];
    const ids = Array.isArray(t.deps) ? t.deps : [];
    for (const raw of ids) {
      const pred = trimmedString(raw);
      if (pred === '') continue;
      const m = isRecord(meta[pred]) ? (meta[pred] as Record<string, unknown>) : {};
      listed.push({
        pred,
        type: coerceType(ctx, where, succ, m.ty),
        lag: coerceLag(ctx, where, succ, m.lag),
        legacy: false,
      });
    }
    for (const pred of Object.keys(meta)) {
      if (!ids.includes(pred)) {
        warn(
          ctx,
          'dmeta-orphan',
          `${where} row "${succ.name}": link metadata for a link that is not listed; dropped.`,
        );
      }
    }
    // Legacy single-predecessor fields: converted, never kept alongside.
    const legacyPred = trimmedString(t.dep);
    if (legacyPred !== '') {
      listed.push({
        pred: legacyPred,
        type: coerceType(ctx, where, succ, t.dtype),
        lag: coerceLag(ctx, where, succ, t.lag),
        legacy: true,
      });
    }

    for (const d of listed) {
      const label = `${where} row "${succ.name}"`;
      const pred = byLegacy.get(d.pred);
      if (pred === undefined) {
        warn(
          ctx,
          'dep-unknown-target',
          `${label}: depends on an id that is not in this board; dropped.`,
        );
        continue;
      }
      if (pred.key === succ.key) {
        warn(ctx, 'dep-self', `${label}: depends on itself; dropped.`);
        continue;
      }
      if (isAncestor(pred.key, succ.key) || isAncestor(succ.key, pred.key)) {
        warn(
          ctx,
          'dep-hierarchy',
          `${label}: link with "${pred.name}" joins a row and its own ancestor; dropped.`,
        );
        continue;
      }
      const pair = `${pred.key}>${succ.key}`;
      if (pairs.has(pair)) {
        warn(ctx, 'dep-duplicate', `${label}: link from "${pred.name}" repeats; dropped.`);
        continue;
      }
      if (reaches(succ.key, pred.key)) {
        warn(ctx, 'dep-cycle', `${label}: link from "${pred.name}" would close a cycle; dropped.`);
        continue;
      }
      pairs.add(pair);
      edges.set(pred.key, [...(edges.get(pred.key) ?? []), succ.key]);
      out.push({ predKey: pred.key, succKey: succ.key, type: d.type, lagDays: d.lag });
      if (d.legacy) {
        warn(ctx, 'dep-legacy-converted', `${label}: legacy single-predecessor fields converted.`);
      }
    }
  }
  return out;
}

function coerceType(ctx: PlanContext, where: string, row: PlanRow, raw: unknown): DependencyType {
  if (raw === undefined || raw === null || raw === '') return 'FS';
  if (typeof raw === 'string' && DEP_TYPES.includes(raw)) return raw as DependencyType;
  warn(
    ctx,
    'dep-type-unknown',
    `${where} row "${row.name}": link type ${JSON.stringify(raw)} became FS.`,
  );
  return 'FS';
}

function coerceLag(ctx: PlanContext, where: string, row: PlanRow, raw: unknown): number {
  if (raw === undefined || raw === null || raw === '') return 0;
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    warn(
      ctx,
      'dep-lag-invalid',
      `${where} row "${row.name}": lag ${JSON.stringify(raw)} became 0.`,
    );
    return 0;
  }
  const lag = Math.min(365, Math.max(-365, Math.round(n)));
  if (lag !== n)
    warn(ctx, 'dep-lag-adjusted', `${where} row "${row.name}": lag ${n} became ${lag}.`);
  return lag;
}

// ---------------------------------------------------------------------------
// Plan: the whole export
// ---------------------------------------------------------------------------

const CONSUMED_TOP_LEVEL = new Set(['owners', 'areas', 'projects', 'budgetGroups', 'version']);

function countOf(v: unknown): number {
  if (Array.isArray(v)) return v.length;
  if (isRecord(v)) return Object.keys(v).length;
  return v === undefined || v === null || v === '' ? 0 : 1;
}

/** Everything the file carries that this importer deliberately leaves behind. */
function listNotImported(data: UfExport): NotImported[] {
  const out: NotImported[] = [];
  for (const [key, value] of Object.entries(data)) {
    if (CONSUMED_TOP_LEVEL.has(key)) continue;
    if (key === 'devops' && isRecord(value)) {
      const last = value.last;
      const lastItems =
        isRecord(last) && Array.isArray(last.items) ? last.items.length : countOf(last);
      if (last !== undefined) out.push({ key: 'devops.last', count: lastItems });
      if (value.removed !== undefined)
        out.push({ key: 'devops.removed', count: countOf(value.removed) });
      const rest = Object.keys(value).filter((k) => k !== 'last' && k !== 'removed').length;
      if (rest > 0) out.push({ key: 'devops (settings)', count: rest });
      continue;
    }
    out.push({ key, count: countOf(value) });
  }
  // Per-record data the target has no column for, by design.
  let emails = 0;
  let planClosed = 0;
  let collapsed = 0;
  let boardSnap = 0;
  for (const o of Array.isArray(data.owners) ? data.owners : []) {
    if (isRecord(o) && trimmedString(o.email) !== '') emails += 1;
  }
  for (const p of data.projects) {
    if (!isRecord(p)) continue;
    if (p.planClosed === true) planClosed += 1;
    if (isRecord(p.ado) && typeof p.ado.snap === 'string' && p.ado.snap !== '') boardSnap += 1;
    for (const t of Array.isArray(p.tasks) ? p.tasks : []) {
      if (isRecord(t) && t.collapsed === true) collapsed += 1;
    }
  }
  const extra: NotImported[] = [
    { key: 'owners[].email', count: emails },
    { key: 'projects[].planClosed (true)', count: planClosed },
    { key: 'projects[].ado.snap', count: boardSnap },
    { key: 'tasks[].collapsed (true)', count: collapsed },
  ];
  return [...out.filter((e) => e.count > 0), ...extra.filter((e) => e.count > 0)];
}

/** Turn the export into rows. Pure: no database, no clock, no randomness. */
export function planImport(data: UfExport): ImportPlan {
  const ctx: PlanContext = { warnings: [], people: new Map(), areas: new Map() };

  // Areas: the declared list first (display order), then any an owner uses alone.
  const addArea = (raw: unknown): string | null => {
    const name = trimmedString(raw);
    if (name === '') return null;
    const key = lower(name);
    if (!ctx.areas.has(key)) {
      ctx.areas.set(key, { key, name, position: (ctx.areas.size + 1) * 1000 });
    }
    return key;
  };
  for (const a of Array.isArray(data.areas) ? data.areas : []) addArea(a);

  for (const o of Array.isArray(data.owners) ? data.owners : []) {
    if (!isRecord(o)) continue;
    const name = trimmedString(o.name);
    if (name === '') {
      warn(ctx, 'owner-unnamed', 'An owner has no name; skipped.');
      continue;
    }
    const key = lower(name);
    if (ctx.people.has(key)) {
      warn(
        ctx,
        'owner-duplicate',
        `Owner "${name}" appears twice (ignoring case); the first one is kept.`,
      );
      continue;
    }
    const full = trimmedString(o.full);
    const vendor = full === 'Vendor';
    ctx.people.set(key, {
      key,
      name,
      fullName: vendor || full === '' ? null : full,
      areaKey: addArea(o.area),
      role: trimmedString(o.role) || null,
      kind: vendor ? 'vendor' : 'member',
      active: true,
      legacyName: name,
    });
  }

  const budgetGroups = new Map<string, PlanBudgetGroup>();
  const budgetByLegacyId = new Map<string, string>();
  for (const g of Array.isArray(data.budgetGroups) ? data.budgetGroups : []) {
    if (!isRecord(g)) continue;
    const name = trimmedString(g.name);
    if (name === '') {
      warn(ctx, 'budget-group-unnamed', 'A budget group has no name; skipped.');
      continue;
    }
    const key = lower(name);
    const md = typeof g.md === 'number' && Number.isFinite(g.md) && g.md >= 0 ? g.md : null;
    if (budgetGroups.has(key)) {
      warn(ctx, 'budget-group-duplicate', `Budget group "${name}" appears twice; merged by name.`);
    } else {
      budgetGroups.set(key, {
        key,
        name,
        plannedMdTenths: md === null ? null : Math.round(md * 10),
      });
    }
    const id = trimmedString(g.id);
    if (id !== '') budgetByLegacyId.set(id, key);
  }

  const boards: PlanBoard[] = [];
  const seenBoards = new Set<string>();
  data.projects.forEach((p, i) => {
    const board = planBoard(ctx, p as Record<string, unknown>, i, budgetByLegacyId);
    if (seenBoards.has(board.legacyId)) {
      warn(ctx, 'board-id-duplicate', `board ${i + 1} "${board.name}": id repeats; skipped.`);
      return;
    }
    seenBoards.add(board.legacyId);
    boards.push(board);
  });

  return {
    people: [...ctx.people.values()],
    areas: [...ctx.areas.values()],
    budgetGroups: [...budgetGroups.values()],
    boards,
    warnings: ctx.warnings,
    notImported: listNotImported(data),
  };
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

export interface ImportReport {
  boards: number;
  rows: number;
  rowsByLevel: Record<1 | 2 | 3, number>;
  dependencies: number;
  dependenciesByType: Record<DependencyType, number>;
  milestones: number;
  people: { total: number; referenced: number; unused: number };
  areas: number;
  budgetGroups: number;
  rowsWithAdoId: number;
  /** Leaves (rows with no children) that have neither a start nor an end date. */
  undatedLeaves: number;
  warningsByCode: Record<string, number>;
  warnings: PlanWarning[];
  notImported: NotImported[];
}

/** The counts an operator compares against what they expect before saying yes. */
export function buildReport(plan: ImportPlan): ImportReport {
  const rowsByLevel: Record<1 | 2 | 3, number> = { 1: 0, 2: 0, 3: 0 };
  const dependenciesByType: Record<DependencyType, number> = { FS: 0, SS: 0, FF: 0, SF: 0 };
  const referenced = new Set<string>();
  let rows = 0;
  let milestones = 0;
  let rowsWithAdoId = 0;
  let undatedLeaves = 0;
  let dependencies = 0;
  for (const b of plan.boards) {
    if (b.leadKey !== null) referenced.add(b.leadKey);
    const parents = new Set(b.rows.map((r) => r.parentKey).filter((k): k is string => k !== null));
    for (const r of b.rows) {
      rows += 1;
      rowsByLevel[r.level] += 1;
      if (r.milestone) milestones += 1;
      if (r.adoId !== null) rowsWithAdoId += 1;
      if (r.ownerKey !== null) referenced.add(r.ownerKey);
      if (r.coOwnerKey !== null) referenced.add(r.coOwnerKey);
      if (!parents.has(r.key) && r.startDate === null && r.endDate === null) undatedLeaves += 1;
    }
    for (const d of b.dependencies) {
      dependencies += 1;
      dependenciesByType[d.type] += 1;
    }
  }
  const warningsByCode: Record<string, number> = {};
  for (const w of plan.warnings) warningsByCode[w.code] = (warningsByCode[w.code] ?? 0) + 1;
  return {
    boards: plan.boards.length,
    rows,
    rowsByLevel,
    dependencies,
    dependenciesByType,
    milestones,
    people: {
      total: plan.people.length,
      referenced: plan.people.filter((p) => referenced.has(p.key)).length,
      unused: plan.people.filter((p) => !referenced.has(p.key)).length,
    },
    areas: plan.areas.length,
    budgetGroups: plan.budgetGroups.length,
    rowsWithAdoId,
    undatedLeaves,
    warningsByCode,
    warnings: plan.warnings,
    notImported: plan.notImported,
  };
}

/** Plain text for a terminal. `messages: false` prints warning counts only. */
export function formatReport(report: ImportReport, opts: { messages?: boolean } = {}): string {
  const r = report;
  const lines = [
    `Boards                 ${r.boards}`,
    `Rows                   ${r.rows}  (L1 ${r.rowsByLevel[1]} / L2 ${r.rowsByLevel[2]} / L3 ${r.rowsByLevel[3]})`,
    `Dependencies           ${r.dependencies}  (FS ${r.dependenciesByType.FS} / SS ${r.dependenciesByType.SS} / FF ${r.dependenciesByType.FF} / SF ${r.dependenciesByType.SF})`,
    `Milestones             ${r.milestones}`,
    `People                 ${r.people.total}  (referenced ${r.people.referenced} / unused ${r.people.unused})`,
    `Areas                  ${r.areas}`,
    `Budget groups          ${r.budgetGroups}`,
    `Rows with an ADO id    ${r.rowsWithAdoId}`,
    `Undated leaves         ${r.undatedLeaves}`,
    '',
    `Warnings               ${r.warnings.length}`,
  ];
  for (const [code, n] of Object.entries(r.warningsByCode).sort()) {
    lines.push(`  ${code.padEnd(26)} ${n}`);
  }
  if (opts.messages === true) {
    lines.push('');
    for (const w of r.warnings) lines.push(`  [${w.code}] ${w.message}`);
  }
  lines.push('', 'Not imported');
  for (const n of r.notImported) lines.push(`  ${n.key.padEnd(30)} ${n.count}`);
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Execute
// ---------------------------------------------------------------------------

export type ImportMode = 'insert-missing' | 'replace';

export interface ExecuteOptions {
  mode: ImportMode;
  /** In replace mode: delete boards even if someone edited them in the app. */
  force?: boolean;
  /** ISO timestamp written to created_at / updated_at. */
  now: string;
  /** Imports are nobody's change: always null, and no tl_change row is written. */
  actor: null;
  /** Do all the work, then roll the transaction back. */
  dryRun?: boolean;
}

export interface ExecuteCounts {
  boards: number;
  rows: number;
  dependencies: number;
  people: number;
  areas: number;
  budgetGroups: number;
}

export type ExecuteResult =
  | {
      ok: true;
      mode: ImportMode;
      dryRun: boolean;
      inserted: ExecuteCounts;
      /** People, areas and budget groups that already existed and were reused. */
      reused: { people: number; areas: number; budgetGroups: number };
      skippedBoards: string[];
      deletedBoards: number;
    }
  | { ok: false; reason: 'edited-in-app'; boards: string[] };

/** 21 characters of `[A-Za-z0-9_-]`, like the ids the app mints. */
export function newId(): string {
  const bytes = randomUUID().replaceAll('-', '');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  let out = '';
  for (let i = 0; i < 21; i += 1) {
    out += alphabet[Number.parseInt(bytes.slice(i, i + 2), 16) % alphabet.length];
  }
  return out;
}

class DryRunRollback extends Error {}

const CHUNK = 100;

async function insertMany(
  tx: PgConnection,
  table: string,
  columns: readonly string[],
  rows: readonly unknown[][],
): Promise<void> {
  for (let at = 0; at < rows.length; at += CHUNK) {
    const slice = rows.slice(at, at + CHUNK);
    const params: unknown[] = [];
    const tuples = slice.map((row) => {
      const marks = row.map((v) => {
        params.push(v);
        return `$${params.length}`;
      });
      return `(${marks.join(', ')})`;
    });
    await tx.query(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES ${tuples.join(', ')}`,
      params,
    );
  }
}

/** Write a plan in ONE transaction; a throw anywhere leaves the database untouched. */
export async function executeImport(
  db: PgDatabase,
  plan: ImportPlan,
  opts: ExecuteOptions,
): Promise<ExecuteResult> {
  const now = opts.now;
  const dryRun = opts.dryRun === true;
  let result: ExecuteResult | undefined;
  try {
    await db.transact(async (tx) => {
      const written = await writePlan(tx, plan, opts, now, dryRun);
      result = written;
      if (dryRun || !written.ok) throw new DryRunRollback();
    });
  } catch (e) {
    if (!(e instanceof DryRunRollback)) throw e;
  }
  return result as ExecuteResult;
}

async function writePlan(
  tx: PgConnection,
  plan: ImportPlan,
  opts: ExecuteOptions,
  now: string,
  dryRun: boolean,
): Promise<ExecuteResult> {
  let deletedBoards = 0;
  if (opts.mode === 'replace') {
    const imported = await tx.query<{ id: string }>(
      'SELECT id FROM tl_board WHERE legacy_id IS NOT NULL',
    );
    const ids = imported.map((b) => b.id);
    if (ids.length > 0) {
      const marks = ids.map((_, i) => `$${i + 1}`).join(', ');
      if (opts.force !== true) {
        const edited = await tx.query<{ scope_id: string }>(
          `SELECT DISTINCT scope_id FROM tl_change
            WHERE scope = 'board' AND actor IS NOT NULL AND scope_id IN (${marks})`,
          ids,
        );
        if (edited.length > 0) {
          return { ok: false, reason: 'edited-in-app', boards: edited.map((e) => e.scope_id) };
        }
      }
      // tl_row, tl_dependency, tl_baseline and tl_board_quotation go by CASCADE;
      // the feed and the retry ledger carry no foreign key, so they go by hand.
      await tx.query(`DELETE FROM tl_change WHERE scope = 'board' AND scope_id IN (${marks})`, ids);
      await tx.query(`DELETE FROM tl_op WHERE scope = 'board' AND scope_id IN (${marks})`, ids);
      await tx.query(`DELETE FROM tl_board WHERE id IN (${marks})`, ids);
      deletedBoards = ids.length;
    }
  }

  // People, areas and budget groups: upsert by lower(name), never overwrite.
  const areaIds = new Map<string, string>();
  const existingAreas = await tx.query<{ id: string; k: string; position: number }>(
    'SELECT id, lower(name) AS k, position FROM tl_area',
  );
  for (const a of existingAreas) areaIds.set(a.k, a.id);
  const areaBase = existingAreas.reduce((m, a) => Math.max(m, a.position), 0);
  const newAreas = plan.areas.filter((a) => !areaIds.has(a.key));
  for (const a of newAreas) areaIds.set(a.key, newId());
  await insertMany(
    tx,
    'tl_area',
    ['id', 'name', 'position', 'created_at', 'updated_at'],
    newAreas.map((a) => [areaIds.get(a.key), a.name, areaBase + a.position, now, now]),
  );

  const groupIds = new Map<string, string>();
  const existingGroups = await tx.query<{ id: string; k: string }>(
    'SELECT id, lower(name) AS k FROM tl_budget_group',
  );
  for (const g of existingGroups) groupIds.set(g.k, g.id);
  const newGroups = plan.budgetGroups.filter((g) => !groupIds.has(g.key));
  for (const g of newGroups) groupIds.set(g.key, newId());
  await insertMany(
    tx,
    'tl_budget_group',
    ['id', 'name', 'planned_md_tenths', 'created_at', 'updated_at'],
    newGroups.map((g) => [groupIds.get(g.key), g.name, g.plannedMdTenths, now, now]),
  );

  const personIds = new Map<string, string>();
  const existingPeople = await tx.query<{ id: string; k: string }>(
    'SELECT id, lower(name) AS k FROM tl_person',
  );
  for (const p of existingPeople) personIds.set(p.k, p.id);
  const newPeople = plan.people.filter((p) => !personIds.has(p.key));
  for (const p of newPeople) personIds.set(p.key, newId());
  await insertMany(
    tx,
    'tl_person',
    [
      'id',
      'name',
      'full_name',
      'area_id',
      'role',
      'kind',
      'color',
      'active',
      'legacy_name',
      'created_at',
      'updated_at',
    ],
    newPeople.map((p) => [
      personIds.get(p.key),
      p.name,
      p.fullName,
      p.areaKey === null ? null : (areaIds.get(p.areaKey) ?? null),
      p.role,
      p.kind,
      null,
      p.active,
      p.legacyName,
      now,
      now,
    ]),
  );

  // Boards: insert-missing skips a legacy id the store already holds.
  const held = new Set(
    (
      await tx.query<{ legacy_id: string }>(
        'SELECT legacy_id FROM tl_board WHERE legacy_id IS NOT NULL',
      )
    ).map((b) => b.legacy_id),
  );
  const skippedBoards: string[] = [];
  const inserted: ExecuteCounts = {
    boards: 0,
    rows: 0,
    dependencies: 0,
    people: newPeople.length,
    areas: newAreas.length,
    budgetGroups: newGroups.length,
  };
  const boardBase =
    (await tx.query<{ m: number | null }>('SELECT max(position) AS m FROM tl_board'))[0]?.m ?? 0;

  for (const b of plan.boards) {
    if (held.has(b.legacyId)) {
      skippedBoards.push(b.legacyId);
      continue;
    }
    const boardId = newId();
    await insertMany(
      tx,
      'tl_board',
      [
        'id',
        'name',
        'lead_id',
        'planned_md_tenths',
        'budget_group_id',
        'dependency_mode',
        'working_days',
        'ado_feature_id',
        'ado_area_path',
        'position',
        'rev',
        'legacy_id',
        'created_at',
        'created_by',
        'updated_at',
      ],
      [
        [
          boardId,
          b.name,
          b.leadKey === null ? null : personIds.get(b.leadKey),
          b.plannedMdTenths,
          b.budgetGroupKey === null ? null : groupIds.get(b.budgetGroupKey),
          'none',
          31,
          b.adoFeatureId,
          b.adoAreaPath,
          (boardBase as number) + b.position,
          0,
          b.legacyId,
          now,
          null,
          now,
        ],
      ],
    );
    inserted.boards += 1;

    const rowIds = new Map<string, string>();
    for (const r of b.rows) rowIds.set(r.key, newId());
    // Rows are in tree order, so a parent is always written before its children.
    await insertMany(
      tx,
      'tl_row',
      [
        'id',
        'board_id',
        'parent_id',
        'level',
        'position',
        'num',
        'name',
        'color',
        'owner_id',
        'co_owner_id',
        'status',
        'status_override',
        'start_date',
        'end_date',
        'pct',
        'effort_tenths',
        'milestone',
        'tags',
        'ado_id',
        'ado_snapshot',
        'legacy_id',
        'created_at',
        'updated_at',
      ],
      b.rows.map((r) => [
        rowIds.get(r.key),
        boardId,
        r.parentKey === null ? null : rowIds.get(r.parentKey),
        r.level,
        r.position,
        r.num,
        r.name,
        null,
        r.ownerKey === null ? null : personIds.get(r.ownerKey),
        r.coOwnerKey === null ? null : personIds.get(r.coOwnerKey),
        r.status,
        r.statusOverride,
        r.startDate,
        r.endDate,
        r.pct,
        r.effortTenths,
        r.milestone,
        r.tags,
        r.adoId,
        r.adoSnapshot,
        r.legacyId,
        now,
        now,
      ]),
    );
    inserted.rows += b.rows.length;

    await insertMany(
      tx,
      'tl_dependency',
      // strictness is left out: an imported link is NULL, it follows the board.
      ['id', 'board_id', 'pred_id', 'succ_id', 'type', 'lag_days', 'created_at', 'updated_at'],
      b.dependencies.map((d) => [
        newId(),
        boardId,
        rowIds.get(d.predKey),
        rowIds.get(d.succKey),
        d.type,
        d.lagDays,
        now,
        now,
      ]),
    );
    inserted.dependencies += b.dependencies.length;
  }

  return {
    ok: true,
    mode: opts.mode,
    dryRun,
    inserted,
    reused: {
      people: plan.people.length - newPeople.length,
      areas: plan.areas.length - newAreas.length,
      budgetGroups: plan.budgetGroups.length - newGroups.length,
    },
    skippedBoards,
    deletedBoards,
  };
}
