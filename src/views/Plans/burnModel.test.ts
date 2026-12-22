import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type {
  BurnRate,
  DevopsExport,
  DevopsItem,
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
  estimateLines,
  formatNum,
  hasEstimates,
  formatSP,
  isProvisional,
  ledgerSections,
  leafProgress,
  matchedByText,
  monthTicks,
  niceTicks,
  periodText,
  portfolioFigures,
  quietLine,
  rateBasisText,
  statStrip,
  storyRows,
  storyTotals,
} from './burnModel';
import { buildPlansModel, type PlansModel } from './plansModel';
import { TRANCHES, trancheModel } from './plansFixtures';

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

const baseState = {
  projects,
  projectNames: [],
  planLinks: [] as { projectId: string; planId: string }[],
  tagRules: [],
  deliveryConfig: { mdPerSp: 1 },
  burnArchive: [] as { projectName: string }[],
};

/** Harbour is over quote, Lumen has stories and room, Quarry and Northwind are
 *  quiet. As of 2026-12-16, planning off. A plan and a link are offered and ignored. */
function overModel(over: Partial<typeof baseState> = {}, planning?: boolean): PlansModel {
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
    state: { ...baseState, planLinks: [{ projectId: 'h1', planId: 'A' }], ...over },
    projectMD,
    today: '2026-12-17',
    planning,
  });
}

function modelWith(items: DevopsItem[], quoteIds: string[] = ['h1']): PlansModel {
  return buildPlansModel({
    sources: sources(null, devops('2026-12-16', items)),
    state: { ...baseState, projects: projects.filter((p) => quoteIds.includes(p.id)) },
    projectMD,
    today: '2026-12-17',
  });
}

const harbour = (m: PlansModel) => m.groups.find((g) => g.label === 'Harbour')!;

describe('burnHead', () => {
  it('counts the projects over their quote', () => {
    const m = overModel();
    expect(m.portfolio.groups).toBe(2);
    expect(burnHead(m).title).toBe('1 of 2 projects is over its quote');
    const html = renderToStaticMarkup(createElement('div', null, burnHead(m).note));
    const text = html.replace(/<[^>]+>/g, '');
    expect(text).toContain('16 Dec 2026');
    expect(text).toContain('Select a project to chart it.');
  });

  it('plurals the count', () => {
    const m = modelWith(
      [story('s1', ['HARBOUR'], { effort: 50 }), story('s2', ['Lumen'], { effort: 50 })],
      ['h2', 'l1'],
    );
    expect(burnHead(m).title).toBe('2 of 2 projects are over their quotes');
  });

  it('says every project fits when none is over', () => {
    const m = modelWith([story('s1', ['HARBOUR'], { effort: 10 })], ['h2']); // quote 20
    expect(burnHead(m).title).toBe('Every project fits its quote');
  });

  it('says nothing is read yet when every quotation is quiet', () => {
    const m = modelWith([story('s1', ['Nobody'])]);
    expect(burnHead(m).title).toBe('No project has work to read yet');
  });

  it('claims the burn needs an extract when none is imported', () => {
    const m = buildPlansModel({
      sources: sources(null, null),
      state: baseState,
      projectMD,
      today: '2026-12-17',
    });
    expect(burnHead(m).title).toBe('The burn needs a DevOps extract');
    expect(String(burnHead(m).note)).toContain('DevOps extract gives the effort');
  });

  it('states the SP conversion with a link to the setting, once an extract is in', () => {
    const m = overModel({ deliveryConfig: { mdPerSp: 1.5 } });
    const html = renderToStaticMarkup(createElement('div', null, burnHead(m).note));
    const text = html.replace(/<[^>]+>/g, '');
    expect(text).toContain('DevOps effort is story points, counted at 1 SP = 1.5 MD.');
    expect(html).toMatch(/<a href="\/plans\/settings#devops-conversion"[^>]*>change<\/a>/);

    const none = buildPlansModel({
      sources: sources(null, null),
      state: baseState,
      projectMD,
      today: '2026-12-17',
    });
    expect(String(burnHead(none).note)).not.toContain('story points');
  });
});

describe('ledgerSections and quietLine', () => {
  it('folds quiet rows and lists them by name; plans are ignored with planning off', () => {
    const m = overModel();
    expect(m.plans).toEqual([]);
    const s = ledgerSections(m);
    expect(s.rows.map((r) => r.label)).toEqual(['Harbour', 'Lumen']);
    expect(s.quiet.map((r) => r.label)).toEqual(['Northwind', 'Quarry']);
    expect(s.notLinked).toEqual([]);
    expect(quietLine(s.quiet)).toEqual({ count: 2, names: 'Northwind, Quarry' });
  });

  it('separates unlinked plans only when planning is on', () => {
    const s = ledgerSections(overModel({}, true));
    expect(s.notLinked.map((r) => r.label)).toEqual(['Plan B']);
  });

  it('counts tranches as quotations: two quotations, one name', () => {
    const m = buildPlansModel({
      sources: sources(null, devops('2026-12-16', [])),
      state: {
        ...baseState,
        projects: [fxProject('a1', { name: 'Atlas' }), fxProject('a2', { name: 'Atlas' })],
      },
      projectMD,
      today: '2026-12-17',
    });
    expect(quietLine(ledgerSections(m).quiet)).toEqual({ count: 2, names: 'Atlas' });
  });

  it('lists every quotation as a row, folding nothing, when no extract is imported', () => {
    const m = buildPlansModel({
      sources: sources(null, null),
      state: baseState,
      projectMD,
      today: '2026-12-17',
    });
    const s = ledgerSections(m);
    expect(s.quiet).toEqual([]);
    expect(s.rows.map((r) => r.label).sort()).toEqual(['Harbour', 'Lumen', 'Northwind', 'Quarry']);
  });

  it('leaves archived rows out of every section', () => {
    const m = overModel({ burnArchive: [{ projectName: 'Harbour' }] });
    expect(ledgerSections(m).rows.map((r) => r.label)).toEqual(['Lumen']);
    expect(m.archived.map((r) => r.label)).toEqual(['Harbour']);
  });
});

describe('row wording', () => {
  it('words coverage and its thinness', () => {
    expect(coverageLabel(88, 25)).toBe('25 of 88');
    expect(isProvisional(88, 25)).toBe(true);
    expect(isProvisional(10, 5)).toBe(false);
    expect(isProvisional(0, 0)).toBe(false);
  });

  it('formats story points and figures like formatMD', () => {
    expect(formatNum(115.5)).toBe('115.5');
    expect(formatNum(12)).toBe('12');
    expect(formatSP(115.5)).toBe('115.5 SP');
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
  it('derives the figures from the engine totals, with the story points beside them', () => {
    const m = overModel({ deliveryConfig: { mdPerSp: 2 } });
    const s = statStrip(harbour(m));
    expect(m.asOf).toBe('2026-12-16');
    expect(s.burnedMD).toBe(20);
    expect(s.spBurned).toBe(10);
    expect(s.remainingMD).toBe(120);
    expect(s.spRemaining).toBe(60);
    expect(s.backlogMD).toBe(140);
    expect(s.quotedMD).toBe(60);
    expect(s.headroomMD).toBe(-80);
    expect(s.stories).toBe(7);
    expect(s.sized).toBe(7);
    expect(s.provisional).toBe(false);
    expect(s.ratePerWeek).toBe(5); // 20 MD in the four whole weeks / 4
    expect(s.basis).toBe('from Closed Dates, last 4 weeks');
  });

  it('has no rate without Closed Dates and flags thin coverage', () => {
    const m = overModel();
    const lumen = m.groups.find((g) => g.label === 'Lumen')!;
    const s = statStrip(lumen);
    expect(s.ratePerWeek).toBeNull();
    expect(s.basis).toContain('no rate yet');
    const thin = modelWith(
      [
        story('a', ['HARBOUR']),
        story('b', ['HARBOUR'], { effort: null }),
        story('c', ['HARBOUR'], { effort: null }),
      ],
      ['h2'],
    );
    expect(statStrip(thin.groups[0]).provisional).toBe(true);
  });
});

describe('portfolioFigures', () => {
  it('sums the quote and in-flight over the rows the portfolio counts', () => {
    const f = portfolioFigures(overModel());
    expect(f.groups).toBe(2);
    expect(f.quotedMD).toBe(65); // Harbour 60 + Lumen 5; quiet rows are not read
    expect(f.backlogMD).toBe(72);
    expect(f.headroomMD).toBe(-7);
    expect(f.overQuote).toBe(1);
  });
});

describe('the stories behind a row', () => {
  it('words why a story counts under a name', () => {
    expect(matchedByText('own-tag', null)).toBe('name tag');
    expect(matchedByText('prefix', 'HARBOUR-x')).toBe('prefix: HARBOUR-x');
    expect(matchedByText('mapped', 'Legacy')).toBe('your rule: Legacy');
    expect(matchedByText('inherited', '42')).toBe('parent 42');
    expect(matchedByText('own-tags-parent', '42')).toBe('set by parent among several tags');
  });

  it('leaves removed stories out, as the backlog does, and sums the sized ones to the row', () => {
    const m = modelWith(
      [
        story('s1', ['HARBOUR'], { effort: 3 }),
        story('s2', ['HARBOUR'], { effort: 5, state: 'Closed', closedDate: '2026-12-01' }),
        story('s3', ['HARBOUR'], { effort: null }),
        story('s4', ['HARBOUR'], { effort: 8, state: 'Removed' }),
      ],
      ['h2'],
    );
    const row = m.groups[0];
    const list = storyRows(row);
    expect(list.map((s) => s.id)).toEqual(['s1', 's2', 's3']);
    const t = storyTotals(list);
    expect(t).toEqual({ count: 3, sized: 2, sp: 8, md: 8 });
    expect(t.count).toBe(row.totals.effort.stories);
    expect(t.sized).toBe(row.totals.effort.sized);
    expect(t.sp).toBe(row.sp.backlog);
    expect(t.md).toBe(row.totals.effort.backlogMD);
  });

  it('carries the conversion: MD = SP x factor, SP unchanged', () => {
    const items = [
      story('s1', ['HARBOUR'], { effort: 3 }),
      story('s2', ['HARBOUR'], { effort: 5 }),
    ];
    const m = buildPlansModel({
      sources: sources(null, devops('2026-12-16', items)),
      state: { ...baseState, deliveryConfig: { mdPerSp: 1.5 } },
      projectMD,
      today: '2026-12-17',
    });
    const t = storyTotals(storyRows(harbour(m)));
    expect(t.sp).toBe(8);
    expect(t.md).toBe(12);
    expect(harbour(m).totals.effort.backlogMD).toBe(12);
  });
});

describe('burnSeries', () => {
  it('draws actual against the two rules, with no forecast and no plan', () => {
    const m = overModel();
    const s = burnSeries(harbour(m), m.asOf);
    expect(s.empty).toBe(false);
    expect('forecast' in s).toBe(false);
    expect(s.planned).toEqual([]);
    expect(s.planEnd).toBeNull();
    expect(s.backlogMD).toBe(70);
    expect(s.quotedMD).toBe(60);
    expect(s.x0).toBeLessThanOrEqual(s.today);
    expect(s.x1).toBeGreaterThanOrEqual(s.today);
    expect(s.y1).toBeGreaterThanOrEqual(70);
    expect(s.table.length).toBeGreaterThan(0);
  });

  it('starts the stepped actual at zero and steps up at each week', () => {
    const m = overModel();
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

  it('is empty for a row with no sized story', () => {
    const m = modelWith([story('s1', ['HARBOUR'], { effort: null })], ['h2']);
    expect(burnSeries(m.groups[0], m.asOf).empty).toBe(true);
  });

  it('summarises the chart in a sentence, with no forecast in it', () => {
    const m = overModel();
    const text = chartSummary(harbour(m), m.asOf);
    expect(text).toContain('Burn-up for Harbour');
    expect(text).toContain('Burned 10 MD of a 70 MD DevOps backlog');
    expect(text).toContain('Quoted 60 MD');
    expect(text).toContain('over the quote');
    expect(text).not.toMatch(/forecast/i);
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

describe('estimate lines', () => {
  const harbour = (m: PlansModel) => m.groups.find((g) => g.label === 'Harbour')!;

  it('writes a period as months and quarters: one quarter, two quarters, two years', () => {
    expect(periodText(['2026-12', '2026-10', '2026-11'])).toBe('Oct–Dec 2026 · Q4.26');
    expect(periodText(['2027-01', '2027-06'])).toBe('Jan–Jun 2027 · Q1.27–Q2.27');
    expect(periodText(['2026-11', '2027-02'])).toBe('Nov 2026–Feb 2027 · Q4.26–Q1.27');
    expect(periodText([])).toBe('no months');
  });

  it('says used, remaining and the status: used up, then in use', () => {
    const m = trancheModel();
    expect(hasEstimates(m, harbour(m))).toBe(true);
    expect(hasEstimates(m, m.groups.find((g) => g.label === 'Lumen')!)).toBe(false);
    expect(estimateLines(harbour(m))).toEqual({
      lines: [
        {
          projectId: 't4',
          period: 'Oct–Dec 2026 · Q4.26',
          size: '30 MD',
          used: 'used 30 of 30 MD · 100%',
          left: '0 MD remaining',
          status: 'used up',
        },
        {
          projectId: 't1',
          period: 'Jan–Jun 2027 · Q1.27–Q2.27',
          size: '60 MD',
          used: 'used 10 of 60 MD · 17%',
          left: '50 MD remaining',
          status: 'in use',
        },
      ],
      unallocatedMD: 0,
    });
  });

  it('says not started, and over by X on the last estimate past every quote', () => {
    const fresh = estimateLines(harbour(trancheModel({ md: { t4: 50, t1: 60 } }))).lines;
    expect(fresh.map((l) => l.status)).toEqual(['in use', 'not started']);
    expect(fresh[1]).toMatchObject({ used: 'used 0 of 60 MD · 0%', left: '60 MD remaining' });

    const over = estimateLines(harbour(trancheModel({ md: { t4: 30, t1: 4 } }))).lines;
    expect(over[1]).toMatchObject({
      status: 'over',
      used: 'used 10 of 4 MD · 250%',
      left: 'over by 6 MD',
    });
  });

  it('lists descoped and no-Estimate tranches as taking no burn', () => {
    const [t4, t1] = TRANCHES;
    const m = trancheModel({ projects: [{ ...t4, descoped: true }, t1], md: { t4: 30 } });
    expect(estimateLines(harbour(m))).toEqual({
      lines: [
        expect.objectContaining({
          size: 'descoped',
          used: 'takes no burn',
          left: null,
          status: 'descoped',
        }),
        expect.objectContaining({
          size: 'no Estimate',
          used: 'takes no burn',
          left: null,
          status: 'no Estimate',
        }),
      ],
      unallocatedMD: 40,
    });
  });

  it('gives no disclosure without an extract', () => {
    const m = trancheModel({ withExtract: false });
    expect(m.groups.some((g) => hasEstimates(m, g))).toBe(false);
  });
});
