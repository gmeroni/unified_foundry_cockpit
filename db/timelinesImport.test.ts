// The UF_Projects -> Timelines importer: the parse guard, every mapping rule and
// the warning each repair raises, then the write path on a real (in-memory)
// Postgres. All data is the invented fixture in db/__fixtures__; nothing here
// is, or is derived from, the real client file.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { EFFORT_TENTHS_SCALE } from '../src/domain/timelines';
import { openMemoryDb } from './pg.ts';
import {
  buildReport,
  EFFORT_SCALE,
  executeImport,
  formatReport,
  newId,
  normaliseTags,
  parseUfExport,
  planImport,
  type ExecuteOptions,
  type ImportPlan,
  type PlanBoard,
  type UfExport,
} from './timelinesImport.ts';

const FIXTURE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '__fixtures__',
  'uf-projects.sample.json',
);
const raw = (): UfExport => JSON.parse(readFileSync(FIXTURE, 'utf8'));
const NOW = '2026-12-18T00:00:00.000Z';
const run = (over: Partial<ExecuteOptions> = {}): ExecuteOptions => ({
  mode: 'insert-missing',
  now: NOW,
  actor: null,
  ...over,
});

let plan: ImportPlan;
beforeAll(() => {
  plan = planImport(raw());
});

const board = (name: string): PlanBoard => plan.boards.find((b) => b.name === name)!;
const row = (b: PlanBoard, legacy: string) => b.rows.find((r) => r.legacyId === legacy)!;
const codes = (p: ImportPlan = plan) => p.warnings.map((w) => w.code);

/** A one-board export built inline, for rules the fixture does not need to carry. */
function mini(tasks: Record<string, unknown>[], extra: Record<string, unknown> = {}): ImportPlan {
  return planImport({
    owners: [{ name: 'Person A', area: '', role: '', email: '', full: '' }],
    projects: [
      {
        id: 'p',
        name: 'P',
        lead: '',
        tasks: tasks.map((t) => ({ status: 'Da avviare', ...t })),
        ...extra,
      },
    ],
  });
}

describe('parseUfExport', () => {
  it('refuses a file that is not an export at all, even with force', () => {
    expect(parseUfExport([], { force: true }).ok).toBe(false);
    expect(parseUfExport({ projects: 3 }, { force: true }).ok).toBe(false);
    expect(parseUfExport({ projects: [{ name: 'x' }] }, { force: true }).ok).toBe(false);
  });

  it('refuses the stale embedded copy: too few projects, missing keys', () => {
    const stale = parseUfExport({ projects: [{ tasks: [] }] });
    expect(stale.ok).toBe(false);
    if (!stale.ok) {
      expect(stale.errors.join(' ')).toMatch(/changeLog/);
      expect(stale.errors.join(' ')).toMatch(/budgetGroups/);
      expect(stale.errors.join(' ')).toMatch(/owners/);
      expect(stale.errors.join(' ')).toMatch(/1 projects/);
    }
  });

  it('refuses a small file that has every key (the count alone is a guard)', () => {
    expect(parseUfExport(raw()).ok).toBe(false);
  });

  it('accepts a live-shaped export, and any shape with force', () => {
    const live = { ...raw(), projects: Array.from({ length: 16 }, () => ({ tasks: [] })) };
    expect(parseUfExport(live).ok).toBe(true);
    expect(parseUfExport({ projects: [] }, { force: true }).ok).toBe(true);
    expect(parseUfExport(raw(), { force: true }).ok).toBe(true);
  });
});

describe('people, areas, budget groups', () => {
  it('trims names, drops email and colour, keeps the legacy name', () => {
    const d = plan.people.find((p) => p.key === 'person d')!;
    expect(d).toMatchObject({ name: 'Person D', legacyName: 'Person D', active: true });
    expect(JSON.stringify(plan.people)).not.toMatch(/example\.com|#[0-9A-F]{6}/i);
  });

  it('maps Vendor to a vendor with no full name, and blank fields to null', () => {
    expect(plan.people.find((p) => p.key === 'vendor co')).toMatchObject({
      kind: 'vendor',
      fullName: null,
    });
    const e = plan.people.find((p) => p.key === 'person e')!;
    expect(e).toMatchObject({ fullName: null, role: null, kind: 'member' });
    expect(plan.people.find((p) => p.key === 'person a')).toMatchObject({
      fullName: 'Person Alpha',
      role: 'Lead',
    });
  });

  it('creates an inactive person for an unknown name, with a warning', () => {
    expect(plan.people.find((p) => p.key === 'ghost person')).toMatchObject({ active: false });
    expect(codes()).toContain('unknown-owner');
  });

  it('matches a name that differs only in case, with a warning', () => {
    expect(plan.people.some((p) => p.key === 'person g' && p.name === 'Person G')).toBe(true);
    expect(plan.people.filter((p) => p.key === 'person g')).toHaveLength(1);
    expect(codes()).toContain('owner-case-mismatch');
  });

  it('builds areas from the declared list then from owners, in order', () => {
    expect(plan.areas.map((a) => a.name)).toEqual([
      'Area One',
      'Area Two',
      'Area Three',
      'External',
      'Side Team',
    ]);
    expect(plan.areas.map((a) => a.position)).toEqual([1000, 2000, 3000, 4000, 5000]);
    expect(plan.people.find((p) => p.key === 'person g')!.areaKey).toBe('side team');
  });

  it('converts budget groups to tenths', () => {
    expect(plan.budgetGroups).toEqual([
      { key: 'run budget', name: 'Run budget', plannedMdTenths: 1000 },
      { key: 'change budget', name: 'Change budget', plannedMdTenths: 555 },
    ]);
  });
});

describe('boards', () => {
  it('maps name, lead, md, budget group, ADO fields, position', () => {
    const b = board('Harbour Intake');
    expect(b).toMatchObject({
      legacyId: 'h1',
      leadKey: 'person a',
      plannedMdTenths: 125,
      budgetGroupKey: 'run budget',
      adoFeatureId: 9001,
      adoAreaPath: 'Fixture\\Harbour',
      position: 1000,
    });
    expect(board('Dock Migration')).toMatchObject({
      plannedMdTenths: 0,
      adoAreaPath: 'Fixture\\Dock',
      adoFeatureId: null,
      position: 3000,
    });
  });

  it('warns about an unknown budget group and an invalid ADO id', () => {
    expect(board('Quay Reporting').budgetGroupKey).toBeNull();
    expect(codes()).toEqual(expect.arrayContaining(['unknown-budget-group', 'ado-id-invalid']));
  });
});

describe('rows and hierarchy', () => {
  it('puts rows before the first group into a created General group', () => {
    const b = board('Harbour Intake');
    const general = b.rows[0]!;
    expect(general).toMatchObject({ name: 'General', level: 1, parentKey: null, legacyId: null });
    expect(row(b, 'a00').parentKey).toBe(general.key);
    expect(row(b, 'a01')).toMatchObject({ level: 3, parentKey: row(b, 'a00').key });
    expect(codes()).toContain('row-before-first-group');
  });

  it('promotes a level-3 row directly under a group to level 2, with a warning', () => {
    const b = board('Harbour Intake');
    expect(row(b, 'a03')).toMatchObject({ level: 2, parentKey: row(b, 'a02').key });
    expect(codes()).toContain('level-3-promoted');
  });

  it('nests a level-3 row under the nearest previous level-2 row', () => {
    const b = board('Harbour Intake');
    expect(row(b, 'a05')).toMatchObject({ level: 3, parentKey: row(b, 'a04').key });
    expect(row(b, 'a08')).toMatchObject({ level: 3, parentKey: row(b, 'a07').key });
  });

  it('clamps level 4 to 3, with a warning', () => {
    const b = board('Quay Reporting');
    expect(row(b, 'b03').level).toBe(3);
    expect(codes()).toContain('level-clamped');
  });

  it('positions siblings at (index + 1) * 1000 within their parent', () => {
    const b = board('Harbour Intake');
    const phase = row(b, 'a02');
    const kids = b.rows.filter((r) => r.parentKey === phase.key);
    expect(kids.map((r) => r.position)).toEqual(kids.map((_, i) => (i + 1) * 1000));
    expect(b.rows.filter((r) => r.parentKey === null).map((r) => r.position)).toEqual([
      1000, 2000, 3000, 4000,
    ]);
  });

  it('preserves num, and gives a missing or repeated one the lowest free number', () => {
    const b = board('Harbour Intake');
    expect(row(b, 'a04').num).toBe(5);
    expect(row(b, 'a06').num).not.toBe(5);
    const nums = b.rows.map((r) => r.num);
    expect(new Set(nums).size).toBe(nums.length);
    const q = board('Quay Reporting');
    expect(row(q, 'b03').num).toBe(4);
    expect(row(q, 'b04').num).toBe(5);
    expect(codes()).toContain('num-reassigned');
  });

  it('maps every status, including legacy and unknown ones', () => {
    const p = mini(
      ['Da avviare', 'In corso', 'Completato', 'On hold', 'Da iniziare', 'Bloccato', 'Nope'].map(
        (status, i) => ({ id: `s${i}`, level: 1, name: 'x', status, num: i + 1 }),
      ),
    );
    expect(p.boards[0]!.rows.map((r) => r.status)).toEqual([
      'not-started',
      'in-progress',
      'done',
      'on-hold',
      'not-started',
      'on-hold',
      'not-started',
    ]);
    expect(codes(p)).toEqual(['status-unknown']);
  });

  it('maps cstatus to status_override on a phase and on an item', () => {
    const b = board('Harbour Intake');
    expect(row(b, 'a02')).toMatchObject({ status: 'not-started', statusOverride: 'in-progress' });
    expect(row(b, 'a07')).toMatchObject({ level: 2, statusOverride: 'on-hold' });
    expect(row(b, 'a04').statusOverride).toBeNull();
  });

  it('turns empty dates into null and swaps reversed ones with a warning', () => {
    const b = board('Harbour Intake');
    expect(row(b, 'a06')).toMatchObject({ startDate: null, endDate: null });
    expect(row(b, 'a05')).toMatchObject({ startDate: '2026-03-05', endDate: '2026-03-09' });
    expect(row(b, 'a13')).toMatchObject({ startDate: '2026-04-13', endDate: null });
    expect(codes()).toContain('dates-reversed');
  });

  it('drops an impossible date with a warning', () => {
    const q = board('Quay Reporting');
    expect(row(q, 'b04')).toMatchObject({ startDate: null, endDate: null });
    expect(codes().filter((c) => c === 'date-invalid')).toHaveLength(2);
  });

  it('clamps pct to 0..100', () => {
    expect(row(board('Harbour Intake'), 'a12').pct).toBe(100);
    expect(row(board('Harbour Intake'), 'a04').pct).toBe(50);
  });

  it('maps effort: x10, off-scale to nearest with a warning, 0 stays 0, missing is null', () => {
    const b = board('Harbour Intake');
    expect(row(b, 'a04').effortTenths).toBe(20);
    expect(row(b, 'a13').effortTenths).toBe(5);
    expect(row(b, 'a06').effortTenths).toBe(0);
    expect(row(b, 'a09').effortTenths).toBeNull();
    expect(row(b, 'a05').effortTenths).toBe(20); // 2.5: a tie goes to the lower value
    expect(row(b, 'a12').effortTenths).toBe(300); // 40 -> 30
    expect(codes().filter((c) => c === 'effort-off-scale')).toHaveLength(2);
    for (const r of plan.boards.flatMap((x) => x.rows)) {
      expect(r.effortTenths === null || EFFORT_SCALE.includes(r.effortTenths)).toBe(true);
    }
  });

  it('keeps the local effort scale equal to the domain one', () => {
    expect([...EFFORT_SCALE]).toEqual([...EFFORT_TENTHS_SCALE]);
  });

  it('keeps a ranged milestone as a milestone with both dates', () => {
    expect(row(board('Harbour Intake'), 'a09')).toMatchObject({
      milestone: true,
      startDate: '2026-03-20',
      endDate: '2026-03-24',
    });
  });

  it('normalises tags: trim, drop empties, de-duplicate ignoring case', () => {
    expect(row(board('Harbour Intake'), 'a04').tags).toBe('alpha;beta');
    expect(normaliseTags(' ; ')).toBe('');
    expect(normaliseTags(undefined)).toBe('');
    expect(normaliseTags('A; a ;B')).toBe('A;B');
  });

  it('maps ADO id and keeps the snapshot raw, including a snapshot with no id', () => {
    const b = board('Harbour Intake');
    expect(row(b, 'a04')).toMatchObject({ adoId: 1001, adoSnapshot: '["s1","s2"]' });
    expect(row(b, 'a08')).toMatchObject({ adoId: null, adoSnapshot: '["awaiting"]' });
  });

  it('ignores per-user view state', () => {
    expect(JSON.stringify(plan.boards)).not.toMatch(/collapsed/);
  });

  it('resolves owner and co-owner to person keys', () => {
    const r = row(board('Harbour Intake'), 'a04');
    expect(r).toMatchObject({ ownerKey: 'person b', coOwnerKey: 'person c' });
    expect(row(board('Harbour Intake'), 'a06').ownerKey).toBeNull();
  });
});

describe('dependencies', () => {
  const deps = (b: PlanBoard) =>
    b.dependencies.map((d) => {
      const name = (k: string) => b.rows.find((r) => r.key === k)!.legacyId;
      return `${name(d.predKey)}>${name(d.succKey)}:${d.type}:${d.lagDays}`;
    });

  it('reads type and lag from dmeta, defaulting to FS and 0', () => {
    const d = deps(board('Harbour Intake'));
    expect(d).toContain('a04>a06:SS:2');
    expect(d).toContain('a04>a08:FF:-1');
    expect(d).toContain('a02>a11:SF:3');
    expect(d).toContain('a11>a04:FS:0');
  });

  it('converts the legacy single-predecessor fields', () => {
    expect(deps(board('Harbour Intake'))).toContain('a11>a12:FF:1');
    expect(codes()).toContain('dep-legacy-converted');
  });

  it('keeps a link to a phase that is not an ancestor', () => {
    expect(deps(board('Harbour Intake')).some((d) => d.startsWith('a02>a11'))).toBe(true);
  });

  it('drops a self link, an unknown target, a duplicate, an ancestor link and a cycle', () => {
    const c = codes();
    for (const code of [
      'dep-self',
      'dep-unknown-target',
      'dep-duplicate',
      'dep-hierarchy',
      'dep-cycle',
    ]) {
      expect(c).toContain(code);
    }
    const d = deps(board('Harbour Intake'));
    expect(d.some((x) => x.startsWith('a06>a11'))).toBe(false); // the cycle closer
    expect(d.some((x) => x.startsWith('a02>a09'))).toBe(false); // phase to its own child
  });

  it('keeps a DevOps work item on the first row only, as migration 0019 requires', () => {
    const p = mini([
      { id: 'x', level: 1, name: 'x', num: 1, ado: { id: 4242 } },
      { id: 'y', level: 1, name: 'y', num: 2, ado: { id: 4242 } },
      { id: 'z', level: 1, name: 'z', num: 3, ado: { id: 4343 } },
    ]);
    expect(p.boards[0]!.rows.filter((r) => r.legacyId !== null).map((r) => r.adoId)).toEqual([
      4242,
      null,
      4343,
    ]);
    expect(codes(p)).toEqual(['ado-id-duplicate']);
  });

  it('drops a link to a row that is not on this board', () => {
    const p = mini([{ id: 'x', level: 1, name: 'x', num: 1, deps: ['other'] }]);
    expect(p.boards[0]!.dependencies).toEqual([]);
    expect(codes(p)).toEqual(['dep-unknown-target']);
  });

  it('clamps an out-of-range lag and falls back to FS for an unknown type', () => {
    const d = deps(board('Quay Reporting'));
    expect(d).toContain('b06>b07:FS:365');
    const p = mini([
      { id: 'x', level: 1, name: 'x', num: 1 },
      { id: 'y', level: 1, name: 'y', num: 2, deps: ['x'], dmeta: { x: { ty: 'XX', lag: 1 } } },
    ]);
    expect(p.boards[0]!.dependencies[0]).toMatchObject({ type: 'FS', lagDays: 1 });
    expect(codes(p)).toContain('dep-type-unknown');
  });
});

describe('report', () => {
  it('counts the fixture', () => {
    const r = buildReport(plan);
    expect(r).toMatchObject({
      boards: 3,
      rows: 31,
      rowsByLevel: { 1: 8, 2: 18, 3: 5 },
      dependencies: 11,
      dependenciesByType: { FS: 6, SS: 2, FF: 2, SF: 1 },
      milestones: 2,
      people: { total: 10, referenced: 9, unused: 1 },
      areas: 5,
      budgetGroups: 2,
      rowsWithAdoId: 3,
      undatedLeaves: 4,
    });
    expect(r.warnings.length).toBe(Object.values(r.warningsByCode).reduce((a, b) => a + b, 0));
  });

  it('lists what is not imported, with counts', () => {
    const n = Object.fromEntries(plan.notImported.map((e) => [e.key, e.count]));
    expect(n).toMatchObject({
      changeLog: 2,
      backlog: 2,
      backlogAreas: 2,
      'devops.last': 2,
      'devops.removed': 1,
      'owners[].email': 8,
      'tasks[].collapsed (true)': 1,
    });
  });

  it('formats without names in the category counts, and with messages on request', () => {
    const r = buildReport(plan);
    expect(formatReport(r)).not.toMatch(/Harbour/);
    expect(formatReport(r, { messages: true })).toMatch(/Harbour/);
  });
});

describe('newId', () => {
  it('is 21 url-safe characters and does not repeat', () => {
    const ids = Array.from({ length: 200 }, newId);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{21}$/);
    expect(new Set(ids).size).toBe(200);
  });
});

describe('executeImport', () => {
  const count = async (db: Awaited<ReturnType<typeof openMemoryDb>>, table: string) =>
    Number((await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${table}`))[0]!.n);

  it('writes everything the plan says, constraint-valid, with no feed entries', async () => {
    const db = await openMemoryDb();
    const r = await executeImport(db, plan, run());
    expect(r).toMatchObject({
      ok: true,
      dryRun: false,
      skippedBoards: [],
      inserted: { boards: 3, rows: 31, dependencies: 11, people: 10, areas: 5, budgetGroups: 2 },
    });
    expect(await count(db, 'tl_board')).toBe(3);
    expect(await count(db, 'tl_row')).toBe(31);
    expect(await count(db, 'tl_dependency')).toBe(11);
    expect(await count(db, 'tl_person')).toBe(10);
    expect(await count(db, 'tl_change')).toBe(0);

    const boards = await db.query<{ rev: number; dependency_mode: string; working_days: number }>(
      'SELECT rev, dependency_mode, working_days FROM tl_board',
    );
    expect(boards.every((b) => b.rev === 0 && b.dependency_mode === 'none')).toBe(true);
    expect(boards.every((b) => b.working_days === 31)).toBe(true);

    const item = (
      await db.query<{
        name: string;
        start_date: string;
        status: string;
        effort_tenths: number;
        tags: string;
        ado_id: number;
        parent_name: string | null;
      }>(
        `SELECT r.name, r.start_date, r.status, r.effort_tenths, r.tags, r.ado_id, p.name AS parent_name
           FROM tl_row r LEFT JOIN tl_row p ON p.id = r.parent_id WHERE r.legacy_id = 'a04'`,
      )
    )[0]!;
    expect(item).toEqual({
      name: 'Item A',
      start_date: '2026-03-02',
      status: 'in-progress',
      effort_tenths: 20,
      tags: 'alpha;beta',
      ado_id: 1001,
      parent_name: 'Phase One',
    });
    const board = (
      await db.query<{ name: string; planned_md_tenths: number; budget: string; lead: string }>(
        `SELECT b.name, b.planned_md_tenths, g.name AS budget, p.name AS lead
           FROM tl_board b JOIN tl_budget_group g ON g.id = b.budget_group_id
           JOIN tl_person p ON p.id = b.lead_id WHERE b.legacy_id = 'h1'`,
      )
    )[0]!;
    expect(board).toEqual({
      name: 'Harbour Intake',
      planned_md_tenths: 125,
      budget: 'Run budget',
      lead: 'Person A',
    });
    await db.close();
  });

  it('a dry run does all the work and rolls it back', async () => {
    const db = await openMemoryDb();
    const r = await executeImport(db, plan, run({ dryRun: true }));
    expect(r).toMatchObject({ ok: true, dryRun: true, inserted: { rows: 31 } });
    expect(await count(db, 'tl_board')).toBe(0);
    expect(await count(db, 'tl_person')).toBe(0);
    await db.close();
  });

  it('is idempotent: a second insert-missing run skips every board', async () => {
    const db = await openMemoryDb();
    await executeImport(db, plan, run());
    const again = await executeImport(db, plan, run());
    expect(again).toMatchObject({
      ok: true,
      skippedBoards: ['h1', 'q2', 'd3'],
      inserted: { boards: 0, rows: 0, dependencies: 0, people: 0, areas: 0, budgetGroups: 0 },
      reused: { people: 10, areas: 5, budgetGroups: 2 },
    });
    expect(await count(db, 'tl_row')).toBe(31);
    await db.close();
  });

  it('reuses people, areas and budget groups that already exist, by lower(name)', async () => {
    const db = await openMemoryDb();
    await db.query(
      `INSERT INTO tl_person (id, name, kind, active, created_at, updated_at)
       VALUES ('p-existing', 'PERSON A', 'member', true, $1, $1)`,
      [NOW],
    );
    const r = await executeImport(db, plan, run());
    expect(r).toMatchObject({ ok: true, inserted: { people: 9 }, reused: { people: 1 } });
    const lead = await db.query<{ lead_id: string }>(
      `SELECT lead_id FROM tl_board WHERE legacy_id = 'h1'`,
    );
    expect(lead[0]!.lead_id).toBe('p-existing');
    await db.close();
  });

  it('appends boards after existing ones', async () => {
    const db = await openMemoryDb();
    await db.query(
      `INSERT INTO tl_board (id, name, position, created_at, updated_at) VALUES ('mine', 'Mine', 7000, $1, $1)`,
      [NOW],
    );
    await executeImport(db, plan, run());
    const pos = await db.query<{ position: number }>(
      `SELECT position FROM tl_board WHERE legacy_id = 'h1'`,
    );
    expect(pos[0]!.position).toBe(8000);
    await db.close();
  });

  it('replace deletes imported boards (and only those) and imports again', async () => {
    const db = await openMemoryDb();
    await executeImport(db, plan, run());
    await db.query(
      `INSERT INTO tl_board (id, name, position, created_at, updated_at) VALUES ('mine', 'Mine', 1, $1, $1)`,
      [NOW],
    );
    const r = await executeImport(db, plan, run({ mode: 'replace' }));
    expect(r).toMatchObject({ ok: true, deletedBoards: 3, inserted: { boards: 3, rows: 31 } });
    expect(await count(db, 'tl_board')).toBe(4);
    expect(await count(db, 'tl_row')).toBe(31);
    expect(await count(db, 'tl_dependency')).toBe(11);
    await db.close();
  });

  it('replace is refused when someone edited an imported board in the app, unless forced', async () => {
    const db = await openMemoryDb();
    await executeImport(db, plan, run());
    const id = (
      await db.query<{ id: string }>(`SELECT id FROM tl_board WHERE legacy_id = 'q2'`)
    )[0]!.id;
    await db.query(
      `INSERT INTO tl_change (scope, scope_id, rev, seq, at, actor, entity, entity_id, op, diff)
       VALUES ('board', $1, 1, 0, $2, 'auth0|someone', 'row', 'r', 'update', '{}'::jsonb)`,
      [id, NOW],
    );
    const refused = await executeImport(db, plan, run({ mode: 'replace' }));
    expect(refused).toEqual({ ok: false, reason: 'edited-in-app', boards: [id] });
    expect(await count(db, 'tl_row')).toBe(31); // untouched

    const forced = await executeImport(db, plan, run({ mode: 'replace', force: true }));
    expect(forced).toMatchObject({ ok: true, deletedBoards: 3 });
    expect(await count(db, 'tl_change')).toBe(0);
    await db.close();
  });

  it('writes nothing when a row violates a constraint', async () => {
    const db = await openMemoryDb();
    const bad: ImportPlan = JSON.parse(JSON.stringify(plan));
    bad.boards[1]!.rows[0]!.pct = 500; // the plan stage never produces this
    await expect(executeImport(db, bad, run())).rejects.toThrow();
    expect(await count(db, 'tl_board')).toBe(0);
    expect(await count(db, 'tl_person')).toBe(0);
    await db.close();
  });
});
