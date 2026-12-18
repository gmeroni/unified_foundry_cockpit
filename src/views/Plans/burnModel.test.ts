import { describe, expect, it } from 'vitest';
import type {
  BurnRate,
  DevopsExport,
  DevopsItem,
  GroupTotals,
  PlanExport,
  PlanProject,
  PlanSources,
  PlanTask,
  SourceImport,
} from '@/domain/plan';
import { fxProject } from '@/test/fixtures';
import {
  burnHead,
  burnSeries,
  chartSummary,
  coverageLabel,
  forecastRead,
  ledgerSections,
  leafProgress,
  monthTicks,
  niceTicks,
  paceNeeded,
  portfolioFigures,
  quietLine,
  rateBasisText,
  slipLabel,
  slipTone,
  statStrip,
} from './burnModel';
import { buildPlansModel, type PlansModel } from './plansModel';

// Invented names only (check:seed): Harbour, Lumen, Quarry, Northwind.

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

const task = (id: string, start: string, end: string, over: Partial<PlanTask> = {}): PlanTask => ({
  id,
  level: 2,
  name: id,
  owner: '',
  start,
  end,
  status: 'not-started',
  pct: 0,
  leaf: true,
  deps: [],
  ...over,
});

const plan = (id: string, end: string, tasks?: PlanTask[]): PlanProject => ({
  id,
  name: `Plan ${id}`,
  lead: '',
  closed: false,
  tasks: tasks ?? [task(`${id}-t`, '2026-10-01', end)],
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
): PlanSources => ({
  plan: plans ? planImport(plans) : null,
  devops: latest,
  history: { plan: plans ? [planImport(plans)] : [], devops: latest ? [latest] : [] },
});

const projects = [
  fxProject('h1', { name: 'Harbour' }),
  fxProject('h2', { name: 'Harbour' }),
  fxProject('l1', { name: 'Lumen' }),
  fxProject('q1', { name: 'Quarry' }),
  fxProject('n1', { name: 'Northwind' }),
];
const projectMD = new Map([
  ['h1', 40],
  ['h2', 20],
  ['l1', 5],
  ['q1', 30],
  ['n1', 12],
]);

/** Harbour is late and over quote, Lumen has stories and no plan, Quarry and
 *  Northwind are quiet, Plan B is linked to nobody. As of 2026-12-16. */
function lateModel(): PlansModel {
  const items = [
    story('s1', ['HARBOUR'], { state: 'Closed', closedDate: '2026-12-01' }),
    ...['s2', 's3', 's4', 's5', 's6', 's7'].map((id) => story(id, ['HARBOUR'])),
    story('s8', ['Lumen'], { effort: 2 }),
  ];
  return buildPlansModel({
    sources: sources(
      [plan('A', '2026-12-31'), plan('B', '2027-01-31')],
      devops('2026-12-16', items),
    ),
    state: {
      projects,
      projectNames: [],
      planLinks: [{ projectId: 'h1', planId: 'A' }],
      tagRules: [],
    },
    projectMD,
    today: '2026-12-17',
  });
}

function modelWith(items: DevopsItem[], planEnd: string, quoteIds: string[] = ['h1']): PlansModel {
  return buildPlansModel({
    sources: sources([plan('A', planEnd)], devops('2026-12-16', items)),
    state: {
      projects: projects.filter((p) => quoteIds.includes(p.id)),
      projectNames: [],
      planLinks: [{ projectId: quoteIds[0], planId: 'A' }],
      tagRules: [],
    },
    projectMD,
    today: '2026-12-17',
  });
}

const harbour = (m: PlansModel) => m.groups.find((g) => g.label === 'Harbour')!;

describe('burnHead', () => {
  it('counts the groups behind the pace their plans need', () => {
    const m = lateModel();
    expect(m.portfolio.groups).toBe(2);
    expect(burnHead(m).title).toBe('1 of 2 groups is behind the pace its plan needs');
    expect(burnHead(m).note).toContain('16 Dec 2026');
    expect(burnHead(m).note).toContain('1 group has no forecast');
  });

  it('says every group is on pace when none is late and all have a forecast', () => {
    // Every story closed: nothing remaining finishes today, ahead of a March plan end.
    const done = [
      story('s1', ['HARBOUR'], { state: 'Closed', closedDate: '2026-12-01', effort: 10 }),
    ];
    const m = modelWith(done, '2027-03-31', ['h2']);
    // h2's quote is 20 against a backlog of 10: not over.
    expect(burnHead(m).title).toBe("Every group is on its plan's pace");
  });

  it('says so when the pace is fine but a group carries more backlog than quote', () => {
    const done = [
      story('s1', ['HARBOUR'], { state: 'Closed', closedDate: '2026-12-01', effort: 50 }),
    ];
    const m = modelWith(done, '2027-03-31', ['h2']); // quote 20, backlog 50
    expect(burnHead(m).title).toBe(
      "Every group is on its plan's pace, but 1 carries more backlog than quote",
    );
  });

  it('refuses a pace claim for groups with no forecast', () => {
    const m = modelWith([story('s1', ['HARBOUR'])], '2027-03-31', ['h2']);
    // No closed dates, one extract: no rate, so no forecast.
    expect(burnHead(m).title).toBe('No group has a forecast yet');
  });

  it('claims the burn needs an extract when none is imported', () => {
    const m = buildPlansModel({
      sources: sources([plan('A', '2026-12-31')], null),
      state: {
        projects,
        projectNames: [],
        planLinks: [{ projectId: 'h1', planId: 'A' }],
        tagRules: [],
      },
      projectMD,
      today: '2026-12-17',
    });
    expect(burnHead(m).title).toBe('The burn needs a DevOps extract');
    expect(String(burnHead(m).note)).toContain('DevOps extract gives the effort');
  });
});

describe('ledgerSections and quietLine', () => {
  it('folds quiet groups, lists them by name and separates unlinked plans', () => {
    const s = ledgerSections(lateModel());
    expect(s.rows.map((r) => r.label)).toEqual(['Harbour', 'Lumen']);
    expect(s.quiet.map((r) => r.label)).toEqual(['Northwind', 'Quarry']);
    expect(s.notLinked.map((r) => r.label)).toEqual(['Plan B']);
    expect(quietLine(s.quiet)).toEqual({ count: 2, names: 'Northwind, Quarry' });
  });

  it('counts tranches as quotations: two quotations, one name', () => {
    const m = buildPlansModel({
      sources: sources(null, devops('2026-12-16', [])),
      state: {
        projects: [fxProject('a1', { name: 'Atlas' }), fxProject('a2', { name: 'Atlas' })],
        projectNames: [],
        planLinks: [],
        tagRules: [],
      },
      projectMD,
      today: '2026-12-17',
    });
    expect(quietLine(ledgerSections(m).quiet)).toEqual({ count: 2, names: 'Atlas' });
  });

  it('lists every quotation as a row, folding nothing, when no extract is imported', () => {
    const m = buildPlansModel({
      sources: sources([plan('A', '2026-12-31')], null),
      state: {
        projects,
        projectNames: [],
        planLinks: [{ projectId: 'h1', planId: 'A' }],
        tagRules: [],
      },
      projectMD,
      today: '2026-12-17',
    });
    const s = ledgerSections(m);
    expect(s.quiet).toEqual([]);
    expect(s.rows.map((r) => r.label).sort()).toEqual(['Harbour', 'Lumen', 'Northwind', 'Quarry']);
  });
});

describe('row wording', () => {
  // Only the fields forecastRead reads; the rest of GroupTotals is not its business.
  const totals = (stories: number, sized: number, remainingMD: number, slipWeeks: number | null) =>
    ({
      effort: { stories, sized },
      forecast: { remainingMD, finish: '2026-12-17', planEnd: null, slipWeeks },
    }) as unknown as GroupTotals;

  it('never calls a backlog early while stories are still unsized', () => {
    expect(forecastRead(totals(88, 25, 0, -6))).toEqual({
      text: 'sized work done',
      tone: 'none',
      sub: '63 unsized',
    });
    expect(forecastRead(totals(10, 10, 0, -6))).toMatchObject({
      text: '6 wk early',
      tone: 'early',
    });
  });
  it('marks a forecast on a mostly unsized backlog provisional', () => {
    expect(forecastRead(totals(10, 3, 20, 2))?.sub).toMatch(/· provisional$/);
    expect(forecastRead(totals(10, 8, 20, 2))?.sub).not.toMatch(/provisional/);
    expect(forecastRead(totals(10, 8, 20, null))).toMatchObject({
      sub: 'no plan end',
      tone: 'none',
    });
    expect(
      forecastRead({
        ...totals(10, 8, 20, null),
        forecast: { remainingMD: 20, finish: null, planEnd: null, slipWeeks: null },
      } as GroupTotals),
    ).toBeNull();
  });

  it('words the slip and tones it', () => {
    expect(slipLabel(3)).toBe('+3 wk');
    expect(slipLabel(0)).toBe('on plan');
    expect(slipLabel(-2)).toBe('2 wk early');
    expect(slipLabel(null)).toBe('—');
    expect([slipTone(3), slipTone(0), slipTone(-1), slipTone(null)]).toEqual([
      'late',
      'even',
      'early',
      'none',
    ]);
  });

  it('words coverage', () => {
    expect(coverageLabel(88, 25)).toBe('25 of 88');
  });

  it('counts leaf tasks done of total', () => {
    const p = plan('A', '2026-12-31', [
      task('phase', '2026-10-01', '2026-12-31', { leaf: false, status: 'in-progress' }),
      task('t1', '2026-10-01', '2026-11-01', { status: 'done' }),
      task('t2', '2026-11-01', '2026-12-01', { status: 'done' }),
      task('t3', '2026-12-01', '2026-12-31'),
      task('t4', '2026-12-01', '2026-12-31', { status: 'in-progress' }),
    ]);
    expect(leafProgress(p)).toEqual({ done: 2, total: 4, pct: 50 });
    expect(leafProgress(plan('E', '2026-12-31', []))).toEqual({ done: 0, total: 0, pct: 0 });
  });
});

describe('paceNeeded', () => {
  it('divides the remaining MD by whole weeks, rounded up', () => {
    expect(paceNeeded(60, '2026-12-16', '2027-01-06')).toEqual({
      state: 'ok',
      perWeek: 20,
      weeks: 3,
    });
    expect(paceNeeded(60, '2026-12-16', '2027-01-07')).toEqual({
      state: 'ok',
      perWeek: 15,
      weeks: 4,
    });
    // Three days left is one week, never zero.
    expect(paceNeeded(60, '2026-12-16', '2026-12-19')).toEqual({
      state: 'ok',
      perWeek: 60,
      weeks: 1,
    });
  });
  it('names the cases that have no pace', () => {
    expect(paceNeeded(0, '2026-12-16', '2027-01-06').state).toBe('done');
    expect(paceNeeded(60, '2026-12-16', null).state).toBe('no-plan');
    expect(paceNeeded(60, '2026-12-16', '2026-12-16').state).toBe('past');
    expect(paceNeeded(60, '2026-12-16', '2026-11-01')).toEqual({
      state: 'past',
      perWeek: null,
      weeks: 0,
    });
  });
});

describe('rateBasisText', () => {
  const rate = (over: Partial<BurnRate>): BurnRate => ({
    mdPerWeek: 2,
    basis: 'closed-dates',
    windowWeeks: 4,
    from: null,
    to: null,
    ...over,
  });
  it('says where the rate came from', () => {
    expect(rateBasisText(rate({}))).toBe('from Closed Dates, last 4 weeks');
    expect(rateBasisText(rate({ basis: 'import-history', windowWeeks: 2 }))).toBe(
      'from successive extracts',
    );
    expect(rateBasisText(rate({ basis: 'none', mdPerWeek: null }))).toBe(
      'no rate yet: needs a Closed Date column or two extracts a week apart',
    );
  });
});

describe('statStrip', () => {
  it('derives the six figures from the engine totals', () => {
    const m = lateModel();
    const row = harbour(m);
    const s = statStrip(row, m.asOf);
    expect(m.asOf).toBe('2026-12-16');
    expect(s.burnedMD).toBe(10);
    expect(s.inFlightMD).toBe(0);
    expect(s.remainingMD).toBe(60);
    expect(s.headroomMD).toBe(-10); // quote 60, backlog 70
    expect(s.need).toEqual({ state: 'ok', perWeek: 20, weeks: 3 }); // 60 over 15 days
    expect(s.deliveringPerWeek).toBe(2.5); // 10 MD in the four whole weeks / 4
    expect(s.basis).toBe('from Closed Dates, last 4 weeks');
    // Behind = planned at asOf - burned, and the plan has run most of its length.
    const planned = row.totals.plannedToDateMD!;
    expect(s.behindMD).toBeCloseTo(planned - 10, 3);
    expect(s.behindMD!).toBeGreaterThan(40);
  });

  it('is ahead (negative) when burned outruns the planned curve', () => {
    const items = [
      story('s1', ['HARBOUR'], { state: 'Closed', closedDate: '2026-12-01', effort: 50 }),
      story('s2', ['HARBOUR'], { effort: 50 }),
    ];
    // The plan starts 2026-10-01 and ends in 2027-12: today is barely into it.
    const m = modelWith(items, '2027-12-31', ['h2']);
    const s = statStrip(m.groups[0], m.asOf);
    expect(s.behindMD!).toBeLessThan(0);
  });

  it('has no behind figure and no pace without a plan', () => {
    const m = lateModel();
    const lumen = m.groups.find((g) => g.label === 'Lumen')!;
    const s = statStrip(lumen, m.asOf);
    expect(s.behindMD).toBeNull();
    expect(s.need.state).toBe('no-plan');
    expect(s.deliveringPerWeek).toBeNull();
    expect(s.basis).toContain('no rate yet');
  });
});

describe('portfolioFigures', () => {
  it('sums the quote and in-flight over the groups the portfolio counts', () => {
    const m = lateModel();
    const f = portfolioFigures(m);
    expect(f.groups).toBe(2);
    expect(f.quotedMD).toBe(65); // Harbour 60 + Lumen 5; quiet groups are not read
    expect(f.backlogMD).toBe(72);
    expect(f.headroomMD).toBe(-7);
    expect(f.atRisk).toBe(1);
  });
});

describe('burnSeries', () => {
  it('draws the forecast as a dashed segment ending at the backlog, late when slipping', () => {
    const m = lateModel();
    const row = harbour(m);
    const s = burnSeries(row, m.asOf);
    expect(s.empty).toBe(false);
    expect(s.late).toBe(true);
    expect(s.forecast).not.toBeNull();
    expect(s.forecast![1].y).toBe(70);
    expect(s.forecast![0]).toEqual(s.actualEnd);
    expect(s.backlogMD).toBe(70);
    expect(s.quotedMD).toBe(60);
    // The domain holds every drawn thing: today, the plan end and the finish.
    expect(s.x0).toBeLessThanOrEqual(s.today);
    expect(s.x1).toBeGreaterThanOrEqual(s.forecast![1].x);
    expect(s.y1).toBeGreaterThanOrEqual(70);
    expect(s.table.length).toBeGreaterThan(0);
  });

  it('starts the stepped actual at zero and steps up at each week', () => {
    const m = lateModel();
    const s = burnSeries(harbour(m), m.asOf);
    expect(s.actual[0].y).toBe(0);
    expect(s.actual[s.actual.length - 1].y).toBe(10);
    // Stepped: consecutive points share an x or a y, never a diagonal.
    for (let i = 1; i < s.actual.length; i += 1) {
      const a = s.actual[i - 1];
      const b = s.actual[i];
      expect(a.x === b.x || a.y === b.y).toBe(true);
    }
  });

  it('is empty for a group with no sized story', () => {
    const m = modelWith([story('s1', ['HARBOUR'], { effort: null })], '2027-03-31', ['h2']);
    expect(burnSeries(m.groups[0], m.asOf).empty).toBe(true);
  });

  it('summarises the chart in a sentence', () => {
    const m = lateModel();
    const text = chartSummary(harbour(m), m.asOf);
    expect(text).toContain('Burn-up for Harbour');
    expect(text).toContain('Burned 10 MD of a 70 MD DevOps backlog');
    expect(text).toContain('Quoted 60 MD');
    expect(text).toContain('Plan ends 31 Dec 2026');
    expect(text).toMatch(/Forecast finish .*\+\d+ wk/);
  });
});

describe('axes', () => {
  it('picks round y ticks that cover the maximum', () => {
    expect(niceTicks(70)).toEqual([0, 20, 40, 60]);
    expect(niceTicks(640)).toEqual([0, 200, 400, 600]);
    expect(niceTicks(0)).toEqual([0]);
  });
  it('ticks the first of each month, labelling the year on the first and each January', () => {
    const d = (iso: string) => Date.parse(iso) / 86_400_000;
    expect(monthTicks(d('2026-11-15'), d('2027-02-10')).map((t) => t.label)).toEqual([
      'Dec 26',
      'Jan 27',
      'Feb',
    ]);
  });
  it('thins the labels on a long horizon', () => {
    const d = (iso: string) => Date.parse(iso) / 86_400_000;
    expect(monthTicks(d('2026-01-01'), d('2027-12-31')).length).toBeLessThanOrEqual(12);
  });
});
