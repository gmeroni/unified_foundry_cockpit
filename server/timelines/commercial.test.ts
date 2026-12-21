// The Timelines commercial mapping against a real (PGlite) database, and the
// EQUIVALENCE that is the point of it: for the same quotations, boards and DevOps
// extracts, the burn figures of /commercial are the Delivery page's. The
// reference is `buildPlansModel` itself (src/views/Plans/plansModel.ts), fed the
// boards as plans and the board links as `planLinks` with `planning: true`.
//
// Invented names only (check:seed): Harbour Intake (two tranches), Lumen Gateway.
//
// KNOWN, INTENDED DIFFERENCES (src/engine/timelines/commercial.ts header): burn is
// null with no extract or no live quotation, and a group that sums to 0 MD is
// "not priced" (null), neither of which the equivalence cases touch.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { openMemoryDb, type PgDatabase } from '../../db/pg.ts';
import { assembleSnapshot, writeSnapshot } from '../../db/snapshot.ts';
import { insertSourceImport } from '../../db/sources.ts';
import type { AppState } from '../../src/domain/types.ts';
import type { DevopsItem, PlanLink, PlanSources } from '../../src/domain/plan.ts';
import type { TlRow } from '../../src/domain/timelines.ts';
import { computeCost } from '../../src/engine/cost.ts';
import { quotedMDByProject } from '../../src/derive/project.ts';
import { boardAsPlan } from '../../src/engine/timelines/commercial.ts';
import { seedState } from '../../src/state/seed.ts';
import { buildPlansModel } from '../../src/views/Plans/plansModel.ts';
import { listQuotations, loadCommercial } from './commercial.ts';

const NOW = new Date('2026-12-14T12:00:00.000Z');
const TODAY = '2026-12-14';

function baseState(): AppState {
  const s = seedState();
  // The seed carries no client Estimate, and the quote IS the Estimate: give the
  // quotations under test one, or every quoted figure is null.
  const rename: Record<string, Partial<AppState['projects'][number]>> = {
    'prj-01': {
      name: 'Harbour Intake',
      woByQuarter: { 'Q4.26': 'SOW-A1' },
      clientEstimate: 60000,
    },
    'prj-02': { name: '  harbour   intake ', woByQuarter: {}, clientEstimate: 40000 },
    'prj-03': {
      name: 'Lumen Gateway',
      description: 'Gateway for the Lumen estate',
      clientEstimate: 50000,
    },
    'prj-08': { archived: true },
  };
  return {
    ...s,
    projectNames: [],
    planLinks: [],
    deliveryConfig: { mdPerSp: 0.5 },
    projects: s.projects.map((p) => ({ ...p, ...(rename[p.id] ?? {}) })),
  };
}

const row = (boardId: string, id: string, over: Partial<TlRow> = {}): TlRow => ({
  id,
  boardId,
  parentId: null,
  level: 1,
  position: 1000,
  num: 1,
  name: id,
  color: null,
  ownerId: null,
  coOwnerId: null,
  status: 'not-started',
  statusOverride: null,
  start: null,
  end: null,
  pct: 0,
  effortTenths: null,
  milestone: false,
  tags: [],
  adoId: null,
  adoSnapshot: null,
  legacyId: null,
  updatedRev: 0,
  deletedAt: null,
  ...over,
});

const B1: TlRow[] = [
  row('b1', 'b1-g', { num: 1 }),
  row('b1', 'b1-a', {
    parentId: 'b1-g',
    level: 2,
    num: 2,
    position: 1000,
    status: 'done',
    pct: 100,
    effortTenths: 40,
    start: '2026-10-05',
    end: '2026-11-13',
    adoId: 1001,
  }),
  row('b1', 'b1-b', {
    parentId: 'b1-g',
    level: 2,
    num: 3,
    position: 2000,
    status: 'in-progress',
    pct: 30,
    effortTenths: 60,
    start: '2026-11-16',
    end: '2027-01-29',
    adoId: 1003,
  }),
];
const B2: TlRow[] = [
  row('b2', 'b2-g', { num: 1 }),
  row('b2', 'b2-a', {
    parentId: 'b2-g',
    level: 2,
    num: 2,
    status: 'not-started',
    effortTenths: 50,
    start: '2027-01-04',
    end: '2027-03-12',
    adoId: 1004,
  }),
];
const B3: TlRow[] = [
  row('b3', 'b3-a', { num: 1, effortTenths: 10, start: '2026-12-01', end: '2026-12-18' }),
];

const story = (id: string, tags: string[], over: Partial<DevopsItem> = {}): DevopsItem => ({
  id,
  type: 'User Story',
  title: `Story ${id}`,
  effort: 4,
  state: 'New',
  parent: null,
  tags,
  closedDate: null,
  activatedDate: null,
  ...over,
});

const HI = ['HARBOUR INTAKE'];
const LG = ['LUMEN GATEWAY'];

/** Latest extract (with closed dates) and an older one for the history fallback. */
function extracts(withClosedDates: boolean): { latest: DevopsItem[]; older: DevopsItem[] } {
  const c = (d: string): string | null => (withClosedDates ? d : null);
  return {
    latest: [
      story('1001', HI, { effort: 8, state: 'Closed', closedDate: c('2026-11-24') }),
      story('1002', HI, { effort: 4, state: 'Completed', closedDate: c('2026-12-02') }),
      story('1003', HI, { effort: 6, state: 'Active' }),
      story('1004', HI, { effort: 2, state: 'New' }),
      story('1005', HI, { effort: 5, state: 'Removed' }),
      story('2001', LG, { effort: 3, state: 'Closed', closedDate: c('2026-12-07') }),
      story('9', [], { type: 'Epic', effort: 90000, state: 'Active' }),
    ],
    older: [
      story('1001', HI, { effort: 8, state: 'Active' }),
      story('1002', HI, { effort: 4, state: 'New' }),
      story('1003', HI, { effort: 6, state: 'New' }),
    ],
  };
}

let db: PgDatabase;

async function seedBoards(): Promise<void> {
  await db.script(`DELETE FROM tl_board_quotation; DELETE FROM tl_row; DELETE FROM tl_board;`);
  const board = (id: string, plannedTenths: number | null, extra = '') =>
    db.query(
      `INSERT INTO tl_board (id, name, position, planned_md_tenths, created_at, updated_at${extra ? ', ' + extra.split('=')[0] : ''})
       VALUES ($1, $2, 1, $3, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z'${extra ? ', ' + extra.split('=')[1] : ''})`,
      [id, `Board ${id}`, plannedTenths],
    );
  await board('b1', 120);
  await board('b2', null);
  await board('b3', null);
  for (const r of [...B1, ...B2, ...B3]) {
    await db.query(
      `INSERT INTO tl_row (id, board_id, parent_id, level, position, num, name, status, start_date,
         end_date, pct, effort_tenths, ado_id, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'2026-12-01T00:00:00.000Z','2026-12-01T00:00:00.000Z')`,
      [
        r.id,
        r.boardId,
        r.parentId,
        r.level,
        r.position,
        r.num,
        r.name,
        r.status,
        r.start,
        r.end,
        r.pct,
        r.effortTenths,
        r.adoId,
      ],
    );
  }
  const link = (boardId: string, projectId: string, position = 1) =>
    db.query(
      `INSERT INTO tl_board_quotation (board_id, project_id, position, linked_at)
       VALUES ($1, $2, $3, '2026-12-01T00:00:00.000Z')`,
      [boardId, projectId, position],
    );
  await link('b1', 'prj-01');
  await link('b2', 'prj-02');
  await link('b3', 'prj-03');
}

async function seedExtracts(withClosedDates: boolean): Promise<void> {
  await db.query('DELETE FROM source_import');
  const { latest, older } = extracts(withClosedDates);
  const put = (items: DevopsItem[], importedAt: string, label: string) =>
    insertSourceImport(
      db,
      { kind: 'devops', sourceLabel: label, payload: { kind: 'devops', columns: [], items } },
      { importedBy: null, importedAt },
    );
  await put(older, '2026-11-16T09:00:00.000Z', 'older.csv');
  await put(latest, '2026-12-14T09:00:00.000Z', 'latest.csv');
}

beforeAll(async () => {
  db = await openMemoryDb();
  // A full copy: the Monitor settings in baseState() (the factor) must land too.
  await db.transact((tx) => writeSnapshot(tx, baseState(), 1, { monitor: 'replace' }));
});
afterAll(async () => {
  await db.close();
});
beforeEach(async () => {
  await seedBoards();
  await seedExtracts(true);
});

describe('EQUIVALENCE with the Delivery page', () => {
  for (const withClosedDates of [true, false]) {
    it(`burn figures equal buildPlansModel's group totals (${
      withClosedDates ? 'closed dates' : 'import-history rate'
    })`, async () => {
      await seedExtracts(withClosedDates);
      const state = (await assembleSnapshot(db)).data;
      const { latest, older } = extracts(withClosedDates);
      const sources: PlanSources = {
        plan: {
          id: 'p1',
          kind: 'plan',
          importedAt: '2026-12-01T09:00:00.000Z',
          importedBy: null,
          sourceLabel: 'boards',
          payload: {
            kind: 'plan',
            savedAt: null,
            rev: null,
            projects: [boardAsPlan('b1', B1), boardAsPlan('b2', B2), boardAsPlan('b3', B3)],
          },
        },
        devops: {
          id: 'd2',
          kind: 'devops',
          importedAt: '2026-12-14T09:00:00.000Z',
          importedBy: null,
          sourceLabel: 'latest.csv',
          payload: { kind: 'devops', columns: [], items: latest },
        },
        history: { plan: [], devops: [] },
      };
      sources.history.devops = [
        sources.devops!,
        {
          ...sources.devops!,
          id: 'd1',
          importedAt: '2026-11-16T09:00:00.000Z',
          payload: { kind: 'devops', columns: [], items: older },
        },
      ];
      const planLinks: PlanLink[] = [
        { projectId: 'prj-01', planId: 'tl:b1' },
        { projectId: 'prj-02', planId: 'tl:b2' },
        { projectId: 'prj-03', planId: 'tl:b3' },
      ];
      const model = buildPlansModel({
        sources,
        state: { ...state, planLinks },
        projectMD: quotedMDByProject(
          state.projects,
          computeCost(state),
          state.rateConfig.baselineRate,
        ),
        today: TODAY,
        planning: true,
      });
      const ref = model.groups.find((g) => g.group.planIds.includes('tl:b1'));
      expect(ref).toBeDefined();
      const t = ref!.totals;

      const c = await loadCommercial(db, 'b1', { now: NOW });
      expect(c?.burn).not.toBeNull();
      expect(c!.burn).toEqual({
        asOf: '2026-12-14',
        quotedMd: t.quotedMD,
        backlogMd: t.effort.backlogMD,
        burnedMd: t.effort.burnedMD,
        inFlightMd: t.effort.inFlightMD,
        headroomMd: t.headroomMD,
        rateMdPerWeek: t.rate.mdPerWeek,
        rateSource: t.rate.basis,
        remainingMd: t.forecast.remainingMD,
        forecastFinish: t.forecast.finish,
        planEnd: t.forecast.planEnd,
        slipWeeks: t.forecast.slipWeeks,
        actual: t.actual,
        planned: t.planned,
        plannedToDateMd: t.plannedToDateMD,
      });
      // and it is the group we think it is: both tranches, both boards, not Lumen
      expect(ref!.group.projectIds.sort()).toEqual(['prj-01', 'prj-02']);
      expect(c!.group).toEqual({
        nameKeys: ['harbour intake'],
        otherBoardIds: ['b2'],
        otherProjectIds: ['prj-02'],
      });
      // sanity on the substance, so equal-but-empty cannot pass
      expect(t.effort.burnedMD).toBe(6); // (8 + 4) SP x 0.5
      expect(t.effort.inFlightMD).toBe(3);
      expect(t.quotedMD).toBeGreaterThan(0);
      expect(t.rate.basis).toBe(withClosedDates ? 'closed-dates' : 'import-history');
    });
  }
});

describe('loadCommercial', () => {
  it('answers null for a board that does not exist or is deleted', async () => {
    expect(await loadCommercial(db, 'nope', { now: NOW })).toBeNull();
    await db.query("UPDATE tl_board SET deleted_at = '2026-12-10T00:00:00.000Z' WHERE id = 'b3'");
    expect(await loadCommercial(db, 'b3', { now: NOW })).toBeNull();
  });

  it('describes the linked quotation with its WO for the current quarter and its price', async () => {
    const c = await loadCommercial(db, 'b1', { now: NOW });
    expect(c?.quotations).toHaveLength(1);
    expect(c?.quotations[0]).toMatchObject({
      id: 'prj-01',
      name: 'Harbour Intake',
      archived: false,
      missing: false,
      woCurrentQuarter: 'SOW-A1',
      woByQuarter: { 'Q4.26': 'SOW-A1' },
      linkedBoardIds: ['b1'],
    });
    expect(c?.quotations[0].quotedMd).toBeGreaterThan(0);
    expect(c?.quotations[0].quotedEur).toBeGreaterThan(0);
  });

  it('flags a stale link (no such project) and an archived quotation', async () => {
    await db.query(
      `INSERT INTO tl_board_quotation (board_id, project_id, position, linked_at)
       VALUES ('b3', 'ghost', 2, '2026-12-01T00:00:00.000Z'), ('b3', 'prj-08', 3, '2026-12-01T00:00:00.000Z')`,
    );
    const c = await loadCommercial(db, 'b3', { now: NOW });
    const byId = new Map(c!.quotations.map((q) => [q.id, q]));
    expect(byId.get('ghost')).toMatchObject({
      missing: true,
      name: '',
      quotedMd: null,
      quotedEur: null,
    });
    expect(byId.get('prj-08')).toMatchObject({ missing: false, archived: true });
    // an archived quotation is in no delivery group, a live one still is
    expect(c!.group.nameKeys).toEqual(['lumen gateway']);
  });

  it('has burn null and the plan side computed when no DevOps extract is stored', async () => {
    await db.query('DELETE FROM source_import');
    const c = await loadCommercial(db, 'b1', { now: NOW });
    expect(c!.burn).toBeNull();
    expect(c!.devops).toEqual({});
    expect(c!.plan).toEqual({
      plannedMd: 10,
      earnedMd: 5.8, // 4.0 done + 6.0 x 30%
      missingEstimates: 0,
      boardPlannedMd: 12,
      leftMd: 6.2,
      overMd: -2,
    });
    expect(c!.quotations).toHaveLength(1);
  });

  it('bridges rows to DevOps items by ado id, in man-days', async () => {
    const c = await loadCommercial(db, 'b1', { now: NOW });
    expect(c!.devops).toEqual({
      'b1-a': { state: 'Closed', effortMd: 4, closedDate: '2026-11-24', done: true },
      'b1-b': { state: 'Active', effortMd: 3, closedDate: null, done: false },
    });
  });

  it('ignores an archived or deleted other board in the group, never the target', async () => {
    await db.query("UPDATE tl_board SET archived_at = '2026-12-10T00:00:00.000Z' WHERE id = 'b2'");
    const withoutB2 = await loadCommercial(db, 'b1', { now: NOW });
    expect(withoutB2!.group.otherBoardIds).toEqual([]);
    // the archived board is still the target of its own request
    const own = await loadCommercial(db, 'b2', { now: NOW });
    expect(own!.quotations[0].id).toBe('prj-02');
  });

  it('refuses to answer without a snapshot rather than guess', async () => {
    await expect(
      loadCommercial(db, 'b1', {
        now: NOW,
        readState: () => Promise.reject(new Error('the store holds no snapshot')),
      }),
    ).rejects.toThrow('no snapshot');
  });
});

describe('listQuotations', () => {
  it('lists live quotations first, then archived, by name', async () => {
    const all = await listQuotations(db, '', { now: NOW });
    const archivedAt = all.findIndex((q) => q.archived);
    expect(archivedAt).toBeGreaterThan(0);
    expect(all.slice(archivedAt).every((q) => q.archived)).toBe(true);
    const live = all.slice(0, archivedAt).map((q) => q.name);
    expect(live).toEqual([...live].sort((a, b) => a.localeCompare(b)));
  });

  it('searches name, description and WO code, case-insensitively', async () => {
    expect((await listQuotations(db, 'HARBOUR', { now: NOW })).map((q) => q.id)).toEqual(
      expect.arrayContaining(['prj-01', 'prj-02']),
    );
    expect((await listQuotations(db, 'no such quotation', { now: NOW })).map((q) => q.id)).toEqual(
      [],
    );
    expect(
      (await listQuotations(db, 'gateway for the lumen', { now: NOW })).map((q) => q.id),
    ).toEqual(['prj-03']);
    expect((await listQuotations(db, 'sow-a1', { now: NOW })).map((q) => q.id)).toEqual([
      'prj-01',
      'prj-08',
    ]);
  });

  it('carries the current-quarter WO, the quoted MD and the boards that link it', async () => {
    const q = (await listQuotations(db, 'sow-a1', { now: NOW })).find((x) => x.id === 'prj-01')!;
    expect(q).toMatchObject({
      id: 'prj-01',
      woCurrentQuarter: 'SOW-A1',
      linkedBoardIds: ['b1'],
      archived: false,
      descoped: false,
    });
    expect(q.quotedMd).toBeGreaterThan(0);
    const [unlinked] = await listQuotations(db, 'prj-never', { now: NOW });
    expect(unlinked).toBeUndefined();
  });
});
