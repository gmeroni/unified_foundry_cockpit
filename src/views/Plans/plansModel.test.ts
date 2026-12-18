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

const state = (planLinks: { projectId: string; planId: string }[] = []) => ({
  projects,
  projectNames: [],
  planLinks,
  tagRules: [] as TagRule[],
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
      atRisk: 0,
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

  it('dates everything by the DevOps import and orders worst first', () => {
    const items = [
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
    const m = buildPlansModel({
      sources: sources(
        [plan('A', '2026-12-31'), plan('B', '2027-01-31')],
        devops('2026-12-16', items),
      ),
      state: state([{ projectId: 'h1', planId: 'A' }]),
      projectMD,
      today: '2026-12-17',
    });
    expect(m.asOf).toBe('2026-12-16');
    expect(m.report?.unmatchedTagSets.map((t) => t.tags)).toEqual([['No such project']]);

    const [harbour, lumen, quarry, unlinked] = m.groups;
    // Harbour: both tranches by name, plan A by link. Quote 60, backlog 70.
    expect(harbour.label).toBe('Harbour');
    expect(harbour.projects.map((p) => p.id)).toEqual(['h1', 'h2']);
    expect(harbour.plans.map((p) => p.id)).toEqual(['A']);
    expect(harbour.totals.quotedMD).toBe(60);
    expect(harbour.totals.headroomMD).toBe(-10);
    expect(harbour.atRisk).toBe(true);
    // Lumen: stories, no plan, so no slip; headroom 3.
    expect(lumen.label).toBe('Lumen');
    expect(lumen.totals.forecast.slipWeeks).toBeNull();
    expect(lumen.atRisk).toBe(false);
    expect(lumen.quiet).toBe(false);
    expect(quarry.quiet).toBe(true);
    // A plan nobody linked comes last, named after the plan.
    expect(unlinked.quoted).toBe(false);
    expect(unlinked.label).toBe('Plan B');
    expect(unlinked.atRisk).toBe(false);

    expect(m.portfolio).toEqual({
      groups: 2,
      atRisk: 1,
      stories: 8,
      sized: 8,
      backlogMD: 72,
      burnedMD: 10,
      remainingMD: 62,
    });
    // The archived Tidewater tranche is in no group.
    expect(m.groups.some((g) => g.label === 'Tidewater')).toBe(false);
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
    });
    expect(m.staleLinks).toEqual([{ projectId: 'l1', planId: 'GONE' }]);
    // No export at all: nothing has left it.
    const none = buildPlansModel({
      sources: sources(null, null),
      state: state([{ projectId: 'l1', planId: 'GONE' }]),
      projectMD,
      today: '2026-12-17',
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
