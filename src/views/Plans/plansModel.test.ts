import { describe, expect, it } from 'vitest';
import type {
  DevopsExport,
  DevopsItem,
  PlanExport,
  PlanProject,
  PlanSources,
  PlanTask,
  SourceImport,
  TagRule,
} from '@/domain/plan';
import { fxProject } from '@/test/fixtures';
import { buildPlansModel } from './plansModel';
import { TRANCHES, trancheModel } from './plansFixtures';

// Invented names only (check:seed): Harbour, Lumen, Quarry, Tidewater.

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

const task = (id: string, end: string): PlanTask => ({
  id,
  level: 2,
  name: id,
  owner: '',
  start: '2026-10-01',
  end,
  status: 'not-started',
  pct: 0,
  leaf: true,
  deps: [],
});

const plan = (id: string, end: string): PlanProject => ({
  id,
  name: `Plan ${id}`,
  lead: '',
  closed: false,
  tasks: [task(`${id}-t`, end)],
});

const devops = (at: string, items: DevopsItem[]): SourceImport<DevopsExport> => ({
  id: `d-${at}`,
  kind: 'devops',
  importedAt: `${at}T09:00:00.000Z`,
  importedBy: null,
  sourceLabel: 'extract.csv',
  payload: { kind: 'devops', columns: [], items },
});

const planImport = (projects: PlanProject[]): SourceImport<PlanExport> => ({
  id: 'p-1',
  kind: 'plan',
  importedAt: '2026-12-01T09:00:00.000Z',
  importedBy: null,
  sourceLabel: 'plans.html',
  payload: { kind: 'plan', savedAt: '2026-12-01', rev: 1, projects },
});

const sources = (
  plans: PlanProject[] | null,
  latest: SourceImport<DevopsExport> | null,
  older: SourceImport<DevopsExport>[] = [],
): PlanSources => ({
  plan: plans ? planImport(plans) : null,
  devops: latest,
  history: {
    plan: plans ? [planImport(plans)] : [],
    devops: latest ? [latest, ...older] : older,
  },
});

const projects = [
  fxProject('h1', { name: 'Harbour' }),
  fxProject('h2', { name: 'Harbour' }),
  fxProject('l1', { name: 'Lumen' }),
  fxProject('q1', { name: 'Quarry' }),
  fxProject('old', { name: 'Tidewater', archived: true }),
];

const state = (
  planLinks: { projectId: string; planId: string }[] = [],
  over: { mdPerSp?: number; archive?: string[] } = {},
) => ({
  projects,
  projectNames: [],
  planLinks,
  tagRules: [] as TagRule[],
  deliveryConfig: { mdPerSp: over.mdPerSp ?? 1 },
  burnArchive: (over.archive ?? []).map((projectName) => ({ projectName })),
});

const projectMD = new Map([
  ['h1', 40],
  ['h2', 20],
  ['l1', 5],
  ['q1', 30],
  ['old', 99],
]);

describe('buildPlansModel', () => {
  it('is empty and dated today with no sources', () => {
    const m = buildPlansModel({ sources: null, state: state(), projectMD, today: '2026-12-17' });
    expect(m.asOf).toBe('2026-12-17');
    expect(m.report).toBeNull();
    expect(m.plans).toEqual([]);
    expect(m.portfolio).toEqual({
      groups: 0,
      overQuote: 0,
      stories: 0,
      sized: 0,
      backlogMD: 0,
      burnedMD: 0,
      remainingMD: 0,
    });
    // Every quoted name is still a group -- quiet, with nothing to read.
    expect(m.groups.map((g) => [g.label, g.quiet])).toEqual([
      ['Lumen', true],
      ['Quarry', true],
      ['Harbour', true],
    ]);
  });

  const harbourItems = [
    story('s1', ['HARBOUR'], { state: 'Closed', closedDate: '2026-12-01' }),
    story('s2', ['HARBOUR']),
    story('s3', ['HARBOUR']),
    story('s4', ['HARBOUR']),
    story('s5', ['HARBOUR']),
    story('s6', ['HARBOUR']),
    story('s7', ['HARBOUR']),
    story('s8', ['Lumen'], { effort: 2 }),
    story('s9', ['No such project'], { effort: 4 }),
  ];

  it('groups by project name only, dates by the DevOps import and orders by headroom', () => {
    const m = buildPlansModel({
      sources: sources(
        [plan('A', '2026-12-31'), plan('B', '2027-01-31')],
        devops('2026-12-16', harbourItems),
      ),
      // A link and a plan export are offered; with planning off both are ignored.
      state: state([{ projectId: 'h1', planId: 'A' }]),
      projectMD,
      today: '2026-12-17',
    });
    expect(m.planning).toBe(false);
    expect(m.asOf).toBe('2026-12-16');
    expect(m.planImport).toBeNull();
    expect(m.plans).toEqual([]);
    expect(m.staleLinks).toEqual([]);
    expect(m.report?.unmatchedTagSets.map((t) => t.tags)).toEqual([['No such project']]);

    const [harbour, lumen, quarry] = m.groups;
    // Harbour: both tranches by name, no plan. Quote 60, backlog 70.
    // Least headroom first: Harbour -10, Lumen 3, Quarry (quiet) 30.
    expect(m.groups.map((g) => g.label)).toEqual(['Harbour', 'Lumen', 'Quarry']);
    expect(harbour.projects.map((p) => p.id)).toEqual(['h1', 'h2']);
    expect(harbour.plans).toEqual([]);
    expect(harbour.totals.quotedMD).toBe(60);
    expect(harbour.totals.headroomMD).toBe(-10);
    expect(harbour.overQuote).toBe(true);
    expect(harbour.names).toEqual(['Harbour']);
    // Lumen: stories, headroom 3.
    expect(lumen.label).toBe('Lumen');
    expect(lumen.overQuote).toBe(false);
    expect(lumen.quiet).toBe(false);
    expect(quarry.quiet).toBe(true);
    // No plan nobody linked: there are no plans.
    expect(m.groups.every((g) => g.quoted)).toBe(true);
    expect('atRisk' in harbour).toBe(false);

    expect(m.portfolio).toEqual({
      groups: 2,
      overQuote: 1,
      stories: 8,
      sized: 8,
      backlogMD: 72,
      burnedMD: 10,
      remainingMD: 62,
    });
    // The archived Tidewater tranche is in no group.
    expect(m.groups.some((g) => g.label === 'Tidewater')).toBe(false);
  });

  it('keeps plans, links and unlinked plans when planning is on', () => {
    const m = buildPlansModel({
      sources: sources(
        [plan('A', '2026-12-31'), plan('B', '2027-01-31')],
        devops('2026-12-16', harbourItems),
      ),
      state: state([{ projectId: 'h1', planId: 'A' }]),
      projectMD,
      today: '2026-12-17',
      planning: true,
    });
    expect(m.planning).toBe(true);
    const harbour = m.groups.find((g) => g.label === 'Harbour')!;
    expect(harbour.plans.map((p) => p.id)).toEqual(['A']);
    const unlinked = m.groups.find((g) => !g.quoted)!;
    expect(unlinked.label).toBe('Plan B');
    expect(unlinked.overQuote).toBe(false);
  });

  it('splits archived names out of the live rows and every total', () => {
    const m = buildPlansModel({
      sources: sources(null, devops('2026-12-16', harbourItems)),
      state: state([], { archive: ['harbour'] }), // matched by name key, not spelling
      projectMD,
      today: '2026-12-17',
    });
    expect(m.groups.map((g) => g.label)).toEqual(['Lumen', 'Quarry']);
    expect(m.archived.map((g) => g.label)).toEqual(['Harbour']);
    expect(m.archived[0].archived).toBe(true);
    expect(m.groups.every((g) => !g.archived)).toBe(true);
    // Its stories still match it (not "unmatched"), but it is in no total.
    expect(m.archived[0].totals.effort.stories).toBe(7);
    expect(m.report?.unmatchedTagSets.map((t) => t.tags)).toEqual([['No such project']]);
    expect(m.portfolio).toEqual({
      groups: 1,
      overQuote: 0,
      stories: 1,
      sized: 1,
      backlogMD: 2,
      burnedMD: 0,
      remainingMD: 2,
    });
    expect(m.orphans).toEqual([]);
    expect(m.archivedOrphans).toEqual([]);
  });

  it('lists archive entries no project carries any more, so they can be restored', () => {
    const m = buildPlansModel({
      sources: sources(null, devops('2026-12-16', harbourItems)),
      state: state([], { archive: ['Renamed Away', 'harbour'] }),
      projectMD,
      today: '2026-12-17',
    });
    expect(m.archivedOrphans).toEqual(['Renamed Away']);
    expect(m.archived.map((g) => g.label)).toEqual(['Harbour']);
  });

  it('converts story points to man-days once, and keeps the points beside them', () => {
    const items = [
      story('s1', ['HARBOUR'], { effort: 3, state: 'Closed', closedDate: '2026-12-01' }),
      story('s2', ['HARBOUR'], { effort: 5, state: 'Active' }),
      story('s3', ['HARBOUR'], { effort: 2 }),
      story('s4', ['HARBOUR'], { effort: null }),
    ];
    const at = (mdPerSp: number) =>
      buildPlansModel({
        sources: sources(null, devops('2026-12-16', items)),
        state: state([], { mdPerSp }),
        projectMD,
        today: '2026-12-17',
      }).groups.find((g) => g.label === 'Harbour')!;
    const one = at(1);
    const scaled = at(1.5);
    expect(one.totals.effort).toMatchObject({ backlogMD: 10, burnedMD: 3, inFlightMD: 5 });
    expect(scaled.totals.effort).toMatchObject({ backlogMD: 15, burnedMD: 4.5, inFlightMD: 7.5 });
    // Everything in MD scales: the quote comparison, the weekly burn.
    expect(scaled.totals.headroomMD).toBe(60 - 15);
    expect(scaled.totals.actual.at(-1)?.cumulative).toBe(4.5);
    // The story points do not.
    expect(scaled.sp).toEqual({ backlog: 10, burned: 3 });
    expect(one.sp).toEqual({ backlog: 10, burned: 3 });
    expect(scaled.stories.map((l) => [l.id, l.sp, l.md])).toEqual([
      ['s1', 3, 4.5],
      ['s2', 5, 7.5],
      ['s3', 2, 3],
      ['s4', null, null],
    ]);
  });

  it('falls back to 1 SP = 1 MD for a factor the store would refuse', () => {
    const m = buildPlansModel({
      sources: sources(null, devops('2026-12-16', [story('s1', ['HARBOUR'], { effort: 4 })])),
      state: state([], { mdPerSp: 0 }),
      projectMD,
      today: '2026-12-17',
    });
    expect(m.mdPerSp).toBe(1);
    expect(m.groups.find((g) => g.label === 'Harbour')!.totals.effort.backlogMD).toBe(4);
  });

  it('lists every story behind a row with the rule that put it there', () => {
    const items = [
      story('s1', ['HARBOUR']),
      story('s2', ['No such project'], { effort: 4 }),
      story('s3', ['Lumen']),
    ];
    const m = buildPlansModel({
      sources: sources(null, devops('2026-12-16', items)),
      state: state(),
      projectMD,
      today: '2026-12-17',
    });
    const harbour = m.groups.find((g) => g.label === 'Harbour')!;
    expect(harbour.stories).toEqual([
      {
        id: 's1',
        title: 's1',
        state: 'New',
        sp: 10,
        md: 10,
        rule: 'own-tag',
        via: null,
      },
    ]);
    expect(m.groups.find((g) => g.label === 'Lumen')!.stories.map((l) => l.id)).toEqual(['s3']);
  });

  it('lists effort matched to a name no live quotation carries, and counts it in no group', () => {
    const m = buildPlansModel({
      sources: sources(null, devops('2026-12-16', [story('s1', ['Tidewater'], { effort: 6 })])),
      state: { ...state(), projectNames: [{ id: 'n1', name: 'Tidewater' }] },
      projectMD,
      today: '2026-12-17',
    });
    expect(m.orphans).toEqual([{ key: 'tidewater', name: 'Tidewater', stories: 1, backlogMD: 6 }]);
    expect(m.portfolio.backlogMD).toBe(0);
  });

  it('reports links whose plan left the export', () => {
    const m = buildPlansModel({
      sources: sources([plan('A', '2026-12-31')], null),
      state: state([
        { projectId: 'h1', planId: 'A' },
        { projectId: 'l1', planId: 'GONE' },
      ]),
      projectMD,
      today: '2026-12-17',
      planning: true,
    });
    expect(m.staleLinks).toEqual([{ projectId: 'l1', planId: 'GONE' }]);
    // No export at all: nothing has left it.
    const none = buildPlansModel({
      sources: sources(null, null),
      state: state([{ projectId: 'l1', planId: 'GONE' }]),
      projectMD,
      today: '2026-12-17',
      planning: true,
    });
    expect(none.staleLinks).toEqual([]);
  });

  it("feeds past extracts to the rate as history, re-matched with today's names", () => {
    const older = devops('2026-12-02', [
      story('s1', ['harbour'], { state: 'Closed' }),
      story('s2', ['harbour']),
    ]);
    const latest = devops('2026-12-16', [
      story('s1', ['harbour'], { state: 'Closed' }),
      story('s2', ['harbour'], { state: 'Closed' }),
      story('s3', ['harbour']),
    ]);
    const m = buildPlansModel({
      sources: sources(null, latest, [older]),
      state: state(),
      projectMD,
      today: '2026-12-17',
    });
    const harbour = m.groups.find((g) => g.label === 'Harbour');
    // No Closed Date anywhere: the rate comes from the two imports, 10 MD in 2 weeks.
    expect(harbour?.totals.rate.basis).toBe('import-history');
    expect(harbour?.totals.rate.mdPerWeek).toBe(5);
  });
});

describe('buildPlansModel burn per estimate', () => {
  it("draws a name's Burned down its tranches first estimate first, adding up to Burned", () => {
    const row = trancheModel().groups.find((g) => g.label === 'Harbour')!;
    expect(row.totals.effort.burnedMD).toBe(40);
    expect(
      row.estimates.estimates.map((e) => [e.projectId, e.usedMD, e.quotedMD, e.status]),
    ).toEqual([
      ['t4', 30, 30, 'used up'],
      ['t1', 10, 60, 'in use'],
    ]);
    const used = row.estimates.estimates.reduce((n, e) => n + e.usedMD, 0);
    expect(used + row.estimates.unallocatedMD).toBe(row.totals.effort.burnedMD);
    expect(row.estimates.estimates.reduce((n, e) => n + (e.quotedMD ?? 0), 0)).toBe(
      row.totals.quotedMD,
    );
  });

  it('leaves an archived tranche out and lists a descoped one with no burn', () => {
    const [t4, t1] = TRANCHES;
    const m = trancheModel({
      projects: [
        { ...t4, descoped: true },
        t1,
        fxProject('tx', { name: 'Harbour', estimateMonths: ['2026-09'], archived: true }),
      ],
    });
    const row = m.groups.find((g) => g.label === 'Harbour')!;
    expect(row.estimates.estimates.map((e) => [e.projectId, e.status, e.usedMD])).toEqual([
      ['t4', 'descoped', 0],
      ['t1', 'in use', 40],
    ]);
  });
});
