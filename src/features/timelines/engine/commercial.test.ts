import { describe, expect, it } from 'vitest';
import type { DevopsExport, DevopsItem, SourceImport } from '@/domain/plan';
import type { TlRow } from '@/domain/timelines';
import { fxProject } from '@/test/fixtures';
import {
  boardAsPlan,
  boardPlanId,
  buildCommercial,
  toManDays,
  type CommercialInput,
} from './commercial';

// Invented names only (check:seed): Harbour, Lumen, Quarry.

const row = (id: string, over: Partial<TlRow> = {}): TlRow => ({
  id,
  boardId: 'b1',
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

/** group g1 > (t1 done 2 MD, t2 half of 4 MD, t3 unsized), group g2 (a lone leaf, deleted below). */
const rows = (boardId = 'b1'): TlRow[] => [
  row('t2', {
    boardId,
    parentId: 'g1',
    level: 2,
    position: 2000,
    num: 3,
    effortTenths: 40,
    pct: 50,
    status: 'in-progress',
    start: '2026-11-01',
    end: '2026-12-31',
    adoId: 501,
  }),
  row('g1', { boardId, num: 1 }),
  row('t1', {
    boardId,
    parentId: 'g1',
    level: 2,
    position: 1000,
    num: 2,
    effortTenths: 20,
    pct: 100,
    status: 'done',
    start: '2026-10-01',
    end: '2026-10-31',
    adoId: 500,
  }),
  row('t3', {
    boardId,
    parentId: 'g1',
    level: 2,
    position: 3000,
    num: 4,
    end: '2027-01-15',
    adoId: 999,
  }),
  row('gone', { boardId, position: 5000, num: 9, deletedAt: '2026-12-01T00:00:00.000Z' }),
];

const story = (id: string, tags: string[], over: Partial<DevopsItem> = {}): DevopsItem => ({
  id,
  type: 'User Story',
  title: id,
  effort: 10,
  state: 'New',
  parent: null,
  tags,
  closedDate: null,
  activatedDate: null,
  ...over,
});

const extract = (at: string, items: DevopsItem[]): SourceImport<DevopsExport> => ({
  id: `d-${at}`,
  kind: 'devops',
  importedAt: `${at}T09:00:00.000Z`,
  importedBy: null,
  sourceLabel: 'extract.csv',
  payload: { kind: 'devops', columns: [], items },
});

const projects = [
  fxProject('h1', { name: 'Harbour', woByQuarter: { 'Q4.26': 'WO-1' }, clientEstimate: 32000 }),
  fxProject('h2', { name: ' harbour ', clientEstimate: 16000 }),
  fxProject('l1', { name: 'Lumen', descoped: true, clientEstimate: 4000 }),
  fxProject('q1', { name: 'Quarry', archived: true, clientEstimate: 9000 }),
];

const base = (over: Partial<CommercialInput> = {}): CommercialInput => ({
  boardId: 'b1',
  target: { rows: rows(), plannedMdTenths: 80, links: ['h1'] },
  boards: [{ id: 'b1', rows: rows(), links: ['h1'] }],
  state: { projects, projectNames: [], tagRules: [], deliveryConfig: { mdPerSp: 1 } },
  // Quoted MD as quotedMDByProject gives it: descoped and archived are absent.
  projectMD: new Map([
    ['h1', 40],
    ['h2', 20],
  ]),
  devops: extract('2026-12-14', [
    story('500', ['HARBOUR'], { state: 'Closed', effort: 3, closedDate: '2026-12-01' }),
    story('501', ['harbour'], { state: 'Active', effort: 5 }),
    story('7', ['HARBOUR'], { state: 'New', effort: 2 }),
    story('999', [], { type: 'Epic', state: 'Active', effort: 120000 }),
  ]),
  devopsHistory: [],
  today: '2026-12-14',
  currentQuarterKey: 'Q4.26',
  ...over,
});

describe('boardAsPlan', () => {
  it('is depth-first by position, live rows only, with leaves marked', () => {
    const plan = boardAsPlan('b1', rows(), [{ predId: 't1', succId: 't2' }]);
    expect(plan.id).toBe(boardPlanId('b1'));
    expect(plan.id).toBe('tl:b1');
    expect(plan.tasks.map((t) => t.id)).toEqual(['g1', 't1', 't2', 't3']);
    expect(plan.tasks.map((t) => t.leaf)).toEqual([false, true, true, true]);
    expect(plan.tasks.find((t) => t.id === 't2')).toMatchObject({
      level: 2,
      start: '2026-11-01',
      end: '2026-12-31',
      status: 'in-progress',
      pct: 50,
      owner: '',
      deps: ['t1'],
    });
    expect(plan.tasks.find((t) => t.id === 't1')?.deps).toEqual([]);
  });

  it('lets a status override win and drops a parent whose own parent is gone', () => {
    const plan = boardAsPlan('b1', [
      row('a', { statusOverride: 'on-hold' }),
      row('orphan', { parentId: 'dead', level: 2 }),
    ]);
    expect(plan.tasks.map((t) => [t.id, t.status])).toEqual([['a', 'on-hold']]);
  });
});

describe('toManDays', () => {
  it('multiplies sized items and leaves unsized ones alone', () => {
    const out = toManDays([story('a', [], { effort: 3 }), story('b', [], { effort: null })], 0.5);
    expect(out.map((i) => i.effort)).toEqual([1.5, null]);
  });
});

describe('buildCommercial', () => {
  it('fills the quotation, group and burn sides for a linked board', () => {
    const c = buildCommercial(base());
    expect(c.quotations).toEqual([
      {
        id: 'h1',
        name: 'Harbour',
        archived: false,
        descoped: false,
        woCurrentQuarter: 'WO-1',
        quotedMd: 40,
        quotedEur: 32000,
        woByQuarter: { 'Q4.26': 'WO-1' },
        missing: false,
        linkedBoardIds: ['b1'],
      },
    ]);
    // the tranche h2 shares the name key, so it is in the group but not linked here
    expect(c.group).toEqual({ nameKeys: ['harbour'], otherBoardIds: [], otherProjectIds: ['h2'] });
    expect(c.burn).toMatchObject({
      asOf: '2026-12-14',
      quotedMd: 60,
      backlogMd: 10,
      burnedMd: 3,
      inFlightMd: 5,
      headroomMd: 50,
      remainingMd: 7,
      planEnd: '2027-01-15',
    });
  });

  it('computes the plan side with UF formulas', () => {
    const { plan } = buildCommercial(base());
    expect(plan).toEqual({
      plannedMd: 6,
      earnedMd: 4,
      missingEstimates: 1,
      boardPlannedMd: 8,
      leftMd: 4,
      overMd: -2,
    });
  });

  it('leaves board-planned figures null when the board has none, and over null at 0', () => {
    const none = buildCommercial(
      base({ target: { ...base().target, plannedMdTenths: null } }),
    ).plan;
    expect(none).toMatchObject({ boardPlannedMd: null, leftMd: null, overMd: null });
    const zero = buildCommercial(base({ target: { ...base().target, plannedMdTenths: 0 } })).plan;
    expect(zero).toMatchObject({ boardPlannedMd: 0, leftMd: 0 - 4, overMd: null });
  });

  it('flags a stale link as missing and keeps going', () => {
    const c = buildCommercial(
      base({
        target: { ...base().target, links: ['h1', 'gone'] },
        boards: [{ id: 'b1', rows: rows(), links: ['h1', 'gone'] }],
      }),
    );
    expect(c.quotations.map((q) => [q.id, q.missing])).toEqual([
      ['h1', false],
      ['gone', true],
    ]);
    expect(c.quotations[1]).toMatchObject({
      name: '',
      quotedMd: null,
      quotedEur: null,
      woByQuarter: {},
    });
    expect(c.burn?.quotedMd).toBe(60);
  });

  it('reports archived and descoped quotations, never pricing them at zero', () => {
    const c = buildCommercial(
      base({
        target: { ...base().target, links: ['q1', 'l1'] },
        boards: [{ id: 'b1', rows: rows(), links: ['q1', 'l1'] }],
      }),
    );
    const [q1, l1] = c.quotations;
    expect(q1).toMatchObject({ archived: true, quotedMd: null, quotedEur: null });
    expect(l1).toMatchObject({ descoped: true, quotedMd: null, quotedEur: null });
    // the archived one is out of every group: only the descoped one is live
    expect(c.group.otherProjectIds).toEqual([]);
    expect(c.burn).toMatchObject({ quotedMd: null, headroomMd: null });
  });

  it('has no burn with no DevOps extract, but still the plan side', () => {
    const c = buildCommercial(base({ devops: null }));
    expect(c.burn).toBeNull();
    expect(c.devops).toEqual({});
    expect(c.plan.plannedMd).toBe(6);
    expect(c.quotations).toHaveLength(1);
  });

  it('has no burn when the board links nothing live, and does not throw', () => {
    const c = buildCommercial(base({ target: { ...base().target, links: [] }, boards: [] }));
    expect(c.burn).toBeNull();
    expect(c.group).toEqual({ nameKeys: [], otherBoardIds: [], otherProjectIds: [] });
    expect(c.quotations).toEqual([]);
  });

  it('joins two boards sharing a quotation into one group', () => {
    const c = buildCommercial(
      base({
        boards: [
          { id: 'b1', rows: rows(), links: ['h1'] },
          {
            id: 'b2',
            rows: rows('b2').map((r) => ({
              ...r,
              id: `${r.id}-2`,
              parentId: r.parentId && `${r.parentId}-2`,
            })),
            links: ['h1'],
          },
        ],
      }),
    );
    expect(c.group.otherBoardIds).toEqual(['b2']);
    expect(c.quotations[0].linkedBoardIds).toEqual(['b1', 'b2']);
  });

  it('bridges rows to DevOps items by ado id, in man-days, User Stories only', () => {
    const c = buildCommercial(
      base({ state: { ...base().state, deliveryConfig: { mdPerSp: 0.5 } } }),
    );
    expect(c.devops).toEqual({
      t1: { state: 'Closed', effortMd: 1.5, closedDate: '2026-12-01', done: true },
      t2: { state: 'Active', effortMd: 2.5, closedDate: null, done: false },
      // t3 names an Epic: its Effort is euros, so no man-days
      t3: { state: 'Active', effortMd: null, closedDate: null, done: false },
    });
  });

  it('omits a row whose ado id is not in the extract', () => {
    const c = buildCommercial(base({ devops: extract('2026-12-14', [story('500', ['HARBOUR'])]) }));
    expect(Object.keys(c.devops)).toEqual(['t1']);
  });
});
