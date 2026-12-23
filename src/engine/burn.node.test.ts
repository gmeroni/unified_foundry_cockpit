import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { BurnRate, DevopsItem, PlanProject, PlanTask, WeekPoint } from '@/domain/plan';
import { parseDevopsCsv } from '@/importers/parseDevopsCsv';
import {
  burnByEstimate,
  burnRate,
  deliveryGroups,
  effortByName,
  forecast,
  groupTotals,
  plannedCurve,
  storyProgress,
  weeklyBurn,
  plannedTo,
} from './burn';
import { matchNames, matchStories } from './devopsMatch';

const story = (id: string, over: Partial<DevopsItem> = {}): DevopsItem => ({
  id,
  type: 'User Story',
  title: id,
  effort: 1,
  state: 'Closed',
  parent: null,
  tags: [],
  closedDate: null,
  activatedDate: null,
  ...over,
});

const wk = (week: string, md: number): WeekPoint => ({ week, md, cumulative: 0 });

const leaf = (id: string, start: string | null, end: string | null, isLeaf = true): PlanTask => ({
  id,
  level: 2,
  name: id,
  owner: '',
  start,
  end,
  status: 'not-started',
  pct: 0,
  leaf: isLeaf,
  deps: [],
});

describe('storyProgress', () => {
  it('maps the DevOps states, case and spacing insensitive', () => {
    expect(['Completed', 'Closed', 'closed'].map(storyProgress)).toEqual(['done', 'done', 'done']);
    expect(
      ['Active', 'In Progress', 'PR/Testing', 'PR / Testing', 'Blocked'].map(storyProgress),
    ).toEqual(Array(5).fill('in-flight'));
    expect(storyProgress('New')).toBe('not-started');
    expect(storyProgress('Removed')).toBe('removed');
  });

  it('treats an unknown state as in-flight, never done', () => {
    expect(storyProgress('Ready for deployment')).toBe('in-flight');
    expect(storyProgress('')).toBe('in-flight');
  });
});

describe('weeklyBurn', () => {
  it('buckets done stories by ISO-week Monday, fills gaps with 0 and accumulates', () => {
    const out = weeklyBurn([
      story('a', { effort: 3, closedDate: '2026-12-07' }), // Monday
      story('b', { effort: 2, closedDate: '2026-12-13' }), // Sunday, same week
      story('c', { effort: 4, closedDate: '2026-12-28' }),
    ]);
    expect(out).toEqual([
      { week: '2026-12-07', md: 5, cumulative: 5 },
      { week: '2026-12-14', md: 0, cumulative: 5 },
      { week: '2026-12-21', md: 0, cumulative: 5 },
      { week: '2026-12-28', md: 4, cumulative: 9 },
    ]);
  });

  it('ignores stories that are not done, lack a closedDate, or lack an effort', () => {
    expect(
      weeklyBurn([
        story('a', { state: 'Active', closedDate: '2026-12-07' }),
        story('b', { closedDate: null }),
        story('c', { effort: null, closedDate: '2026-12-07' }),
      ]),
    ).toEqual([]);
  });

  it('uses UTC arithmetic: a DST Sunday and a year boundary land on the right Monday', () => {
    expect(weeklyBurn([story('a', { closedDate: '2026-03-29' })])[0].week).toBe('2026-03-23');
    expect(weeklyBurn([story('a', { closedDate: '2027-01-01' })])[0].week).toBe('2026-12-28');
  });
});

describe('burnRate', () => {
  const weekly = [
    wk('2026-11-09', 50), // before the window
    wk('2026-11-16', 2),
    wk('2026-11-23', 4),
    wk('2026-11-30', 0),
    wk('2026-12-07', 6),
    wk('2026-12-14', 100), // the asOf week itself: never averaged in
  ];

  it('closed-dates: the 4 whole weeks before the asOf week, divided by 4', () => {
    expect(burnRate(weekly, '2026-12-17')).toEqual({
      mdPerWeek: 3,
      basis: 'closed-dates',
      windowWeeks: 4,
      from: '2026-11-16',
      to: '2026-12-13',
    });
  });

  it('closed-dates: the window follows the asOf week from a Monday and from a Sunday', () => {
    expect(burnRate(weekly, '2026-12-14').mdPerWeek).toBe(3);
    const sunday = burnRate(weekly, '2026-12-13');
    expect(sunday).toMatchObject({
      from: '2026-11-09',
      to: '2026-12-06',
      mdPerWeek: (50 + 2 + 4 + 0) / 4,
    });
  });

  it('closed-dates: nothing closed in the window is a rate of 0, not no rate', () => {
    const r = burnRate([wk('2026-09-07', 9)], '2026-12-17');
    expect(r).toMatchObject({ mdPerWeek: 0, basis: 'closed-dates' });
  });

  it('closed-dates wins over history when both exist', () => {
    const r = burnRate(weekly, '2026-12-17', [
      { at: '2026-11-26', burnedMD: 0 },
      { at: '2026-12-10', burnedMD: 70 },
    ]);
    expect(r.basis).toBe('closed-dates');
  });

  it('import-history: slope over samples in the trailing 28 days plus the latest', () => {
    const r = burnRate([], '2026-12-17', [
      { at: '2026-10-01', burnedMD: 5 }, // outside 28 days and not the latest: dropped
      { at: '2026-11-26', burnedMD: 10 },
      { at: '2026-12-10', burnedMD: 17 },
    ]);
    expect(r).toEqual({
      mdPerWeek: 3.5,
      basis: 'import-history',
      windowWeeks: 2,
      from: '2026-11-26',
      to: '2026-12-10',
    });
  });

  it('import-history: input order does not matter and a falling total floors at 0', () => {
    const r = burnRate([], '2026-12-17', [
      { at: '2026-12-10', burnedMD: 4 },
      { at: '2026-11-26', burnedMD: 10 },
    ]);
    expect(r).toMatchObject({ basis: 'import-history', mdPerWeek: 0 });
  });

  it('none: no history, one sample, a span under 7 days, or only stale samples', () => {
    const none: BurnRate = { mdPerWeek: null, basis: 'none', windowWeeks: 0, from: null, to: null };
    expect(burnRate([], '2026-12-17')).toEqual(none);
    expect(burnRate([], '2026-12-17', [{ at: '2026-12-10', burnedMD: 1 }])).toEqual(none);
    expect(
      burnRate([], '2026-12-17', [
        { at: '2026-12-10', burnedMD: 1 },
        { at: '2026-12-16', burnedMD: 9 },
      ]),
    ).toEqual(none);
    expect(
      burnRate([], '2026-12-17', [
        { at: '2026-06-01', burnedMD: 1 },
        { at: '2026-07-01', burnedMD: 9 },
      ]),
    ).toEqual(none);
  });
});

describe('plannedCurve', () => {
  it('returns [] when no leaf has both dates', () => {
    expect(plannedCurve(10, [])).toEqual([]);
    expect(
      plannedCurve(10, [leaf('a', '2026-12-07', null), leaf('b', null, '2026-12-08')]),
    ).toEqual([]);
  });

  it('shares the backlog by calendar days and buckets by Monday', () => {
    const out = plannedCurve(8, [
      leaf('a', '2026-12-07', '2026-12-07'),
      leaf('b', '2026-12-14', '2026-12-16'),
    ]);
    expect(out).toEqual([
      { week: '2026-12-07', md: 2, cumulative: 2 },
      { week: '2026-12-14', md: 6, cumulative: 8 },
    ]);
  });

  it('fills the weeks between leaves with 0 and lands on the backlog', () => {
    const out = plannedCurve(6, [
      leaf('a', '2026-12-07', '2026-12-13'),
      leaf('b', '2026-12-28', '2027-01-03'),
    ]);
    expect(out.map((p) => p.week)).toEqual([
      '2026-12-07',
      '2026-12-14',
      '2026-12-21',
      '2026-12-28',
    ]);
    expect(out.map((p) => p.md)).toEqual([3, 0, 0, 3]);
    expect(out[3].cumulative).toBe(6);
  });
});

describe('forecast', () => {
  const rate = (mdPerWeek: number | null): BurnRate => ({
    mdPerWeek,
    basis: mdPerWeek === null ? 'none' : 'closed-dates',
    windowWeeks: 4,
    from: null,
    to: null,
  });

  it('has no finish without a rate or with a rate of 0', () => {
    expect(forecast(10, rate(null), '2026-12-17', '2027-01-24')).toEqual({
      remainingMD: 10,
      finish: null,
      planEnd: '2027-01-24',
      slipWeeks: null,
    });
    expect(forecast(10, rate(0), '2026-12-17', null).finish).toBeNull();
  });

  it('finishes at asOf when nothing remains and there is a rate', () => {
    expect(forecast(0, rate(2), '2026-12-17', null).finish).toBe('2026-12-17');
    expect(forecast(-3, rate(2), '2026-12-17', null).finish).toBe('2026-12-17');
  });

  it('adds ceil(remaining / rate * 7) days', () => {
    expect(forecast(10, rate(5), '2026-12-17', null).finish).toBe('2026-12-31');
    expect(forecast(10, rate(3), '2026-12-17', null).finish).toBe('2027-01-10'); // 23.33 -> 24
  });

  it('rounds the slip to whole weeks, negative when early, null without a plan end', () => {
    expect(forecast(10, rate(3), '2026-12-17', '2027-01-24').slipWeeks).toBe(-2); // -14 days
    expect(forecast(10, rate(3), '2026-12-17', '2026-12-31').slipWeeks).toBe(1); // +10 days
    expect(forecast(10, rate(3), '2026-12-17', null).slipWeeks).toBeNull();
  });
});

describe('deliveryGroups', () => {
  const pr = (id: string, name: string, archived = false) => ({ id, name, archived });
  const plan = (id: string): PlanProject => ({ id, name: id, lead: '', closed: false, tasks: [] });

  it('groups tranches by name, links by plan, and keeps unlinked plans alone', () => {
    const groups = deliveryGroups(
      [{ projectId: 'p1', planId: 'plA' }],
      [plan('plA'), plan('plC')],
      [pr('p1', 'Alpha'), pr('p2', 'ALPHA'), pr('p3', 'Beta')],
    );
    expect(groups.map((g) => [g.nameKeys, g.projectIds, g.planIds])).toEqual([
      [['alpha'], ['p1', 'p2'], ['plA']],
      [['beta'], ['p3'], []],
      [[], [], ['plC']],
    ]);
  });

  it('merges names through a shared plan, in both directions', () => {
    const groups = deliveryGroups(
      [
        { projectId: 'p1', planId: 'plA' },
        { projectId: 'p3', planId: 'plA' },
      ],
      [plan('plA')],
      [pr('p1', 'Alpha'), pr('p3', 'Beta'), pr('p4', 'Beta')],
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      nameKeys: ['alpha', 'beta'],
      projectIds: ['p1', 'p3', 'p4'],
      planIds: ['plA'],
    });
  });

  it('excludes archived projects and ignores links to archived, unknown or absent things', () => {
    const groups = deliveryGroups(
      [
        { projectId: 'old', planId: 'plA' },
        { projectId: 'p1', planId: 'ghost' },
        { projectId: 'nobody', planId: 'plA' },
      ],
      [plan('plA')],
      [pr('p1', 'Alpha'), pr('old', 'Alpha', true), pr('old2', 'Only archived', true)],
    );
    expect(groups.map((g) => [g.nameKeys, g.projectIds, g.planIds])).toEqual([
      [['alpha'], ['p1'], []],
      [[], [], ['plA']],
    ]);
  });

  it('gives an id that is stable under input order and distinct per membership', () => {
    const a = deliveryGroups(
      [{ projectId: 'p1', planId: 'plA' }],
      [plan('plA')],
      [pr('p1', 'Alpha'), pr('p2', 'Alpha')],
    );
    const b = deliveryGroups(
      [{ projectId: 'p1', planId: 'plA' }],
      [plan('plA')],
      [pr('p2', 'Alpha'), pr('p1', 'Alpha')],
    );
    expect(a[0].id).toBe(b[0].id);
    const c = deliveryGroups([], [plan('plA')], [pr('p1', 'Alpha'), pr('p2', 'Alpha')]);
    expect(c.find((g) => g.projectIds.length > 0)?.id).not.toBe(a[0].id);
  });
});

describe('the full pipeline on the closed-date fixture', () => {
  const text = readFileSync(
    fileURLToPath(new URL('../importers/__fixtures__/devops-extract-closed.csv', import.meta.url)),
    'utf8',
  );
  const { items } = parseDevopsCsv(text);
  const asOf = '2026-12-17';

  const proj = (
    id: string,
    name: string,
    flags: { archived?: boolean; descoped?: boolean } = {},
  ) => ({
    id,
    name,
    archived: flags.archived ?? false,
    descoped: flags.descoped ?? false,
  });
  const projects = [
    proj('p1', 'Alpha'),
    proj('p2', 'Alpha'),
    proj('p6', 'Alpha', { descoped: true }),
    proj('p3', 'Beta Portal'),
    proj('p4', 'Gamma'),
    proj('p5', 'Epsilon'),
    proj('p7', 'Old', { archived: true }),
  ];
  const projectMD = new Map([
    ['p1', 20],
    ['p2', 10],
    ['p6', 7],
    ['p3', 15],
    ['p4', 10],
    ['p5', 3],
  ]);
  const plans: PlanProject[] = [
    {
      id: 'plA',
      name: 'A',
      lead: '',
      closed: false,
      tasks: [
        leaf('phase', '2026-12-01', '2027-03-31', false), // a phase: its end is not a deliverable
        leaf('L1', '2026-12-07', '2026-12-20'),
        leaf('L2', '2026-12-21', '2027-01-03'),
        leaf('L3', '2027-02-01', '2027-02-14'),
      ],
    },
    {
      id: 'plB',
      name: 'B',
      lead: '',
      closed: false,
      tasks: [leaf('B1', '2026-12-14', '2026-12-27')],
    },
    {
      id: 'plC',
      name: 'C',
      lead: '',
      closed: false,
      tasks: [leaf('C1', '2026-12-01', '2026-12-31')],
    },
  ];
  const links = [
    { projectId: 'p1', planId: 'plA' },
    { projectId: 'p3', planId: 'plB' },
    { projectId: 'p7', planId: 'plC' }, // archived: ties nothing
  ];

  const names = matchNames([], projects);
  const report = matchStories(items, names);
  const efforts = effortByName(items, report);
  const groups = deliveryGroups(links, plans, projects);
  const totalsFor = (i: number) => {
    const g = groups[i];
    const liveIds = new Set(
      report.matches
        .filter((m) => m.nameKey && g.nameKeys.includes(m.nameKey))
        .map((m) => m.storyId),
    );
    return groupTotals({
      group: g,
      efforts,
      projectMD,
      projects,
      plans,
      stories: items.filter((it) => liveIds.has(it.id)),
      asOf,
    });
  };

  it('names the four live names in project order', () => {
    expect(names.map((n) => n.name)).toEqual(['Alpha', 'Beta Portal', 'Gamma', 'Epsilon']);
  });

  it('counts only live user stories: the 250000-euro Epic and the 40-MD Task are nowhere', () => {
    expect([...efforts.values()]).toEqual([
      {
        nameKey: 'alpha',
        stories: 5,
        sized: 5,
        backlogMD: 18.5,
        burnedMD: 5,
        inFlightMD: 11,
        notStartedMD: 2.5,
      },
      {
        nameKey: 'beta portal',
        stories: 2,
        sized: 2,
        backlogMD: 12,
        burnedMD: 8,
        inFlightMD: 4,
        notStartedMD: 0,
      },
      {
        nameKey: 'gamma',
        stories: 2,
        sized: 1,
        backlogMD: 6,
        burnedMD: 6,
        inFlightMD: 0,
        notStartedMD: 0,
      },
      {
        nameKey: 'epsilon',
        stories: 0,
        sized: 0,
        backlogMD: 0,
        burnedMD: 0,
        inFlightMD: 0,
        notStartedMD: 0,
      },
    ]);
  });

  it('forms the groups in name order, plans-only last', () => {
    expect(groups.map((g) => [g.nameKeys, g.projectIds, g.planIds])).toEqual([
      [['alpha'], ['p1', 'p2', 'p6'], ['plA']],
      [['beta portal'], ['p3'], ['plB']],
      [['epsilon'], ['p5'], []],
      [['gamma'], ['p4'], []],
      [[], [], ['plC']],
    ]);
  });

  it('Alpha: quote 30 (the descoped 7 is out), backlog 18.5, headroom 11.5', () => {
    const t = totalsFor(0);
    expect(t.quotedMD).toBe(30);
    expect(t.effort).toEqual({
      stories: 5,
      sized: 5,
      backlogMD: 18.5,
      burnedMD: 5,
      inFlightMD: 11,
      notStartedMD: 2.5,
    });
    expect(t.headroomMD).toBe(11.5);
  });

  it('Alpha: 5 MD closed in the week of 30 Nov gives 1.25 MD/week and a 3 March finish', () => {
    const t = totalsFor(0);
    expect(t.actual).toEqual([{ week: '2026-11-30', md: 5, cumulative: 5 }]);
    expect(t.rate).toEqual({
      mdPerWeek: 1.25,
      basis: 'closed-dates',
      windowWeeks: 4,
      from: '2026-11-16',
      to: '2026-12-13',
    });
    // remaining 13.5 / 1.25 = 10.8 weeks = 75.6 days -> 76 days after 17 Dec
    expect(t.forecast).toEqual({
      remainingMD: 13.5,
      finish: '2027-03-03',
      planEnd: '2027-02-14',
      slipWeeks: 2,
    });
  });

  it('Alpha: the planned curve spreads 18.5 MD over six leaf-weeks of 18.5/6', () => {
    const t = totalsFor(0);
    expect(t.planned.map((p) => p.week)).toEqual([
      '2026-12-07',
      '2026-12-14',
      '2026-12-21',
      '2026-12-28',
      '2027-01-04',
      '2027-01-11',
      '2027-01-18',
      '2027-01-25',
      '2027-02-01',
      '2027-02-08',
    ]);
    expect(t.planned.filter((p) => p.md > 0)).toHaveLength(6);
    expect(t.planned[0].md).toBeCloseTo(18.5 / 6, 4);
    expect(t.planned[9].cumulative).toBeCloseTo(18.5, 4);
  });

  it('Beta Portal: 8 MD closed gives 2 MD/week, finish 31 Dec, one week late', () => {
    const t = totalsFor(1);
    expect(t.quotedMD).toBe(15);
    expect(t.headroomMD).toBe(3);
    expect(t.rate.mdPerWeek).toBe(2);
    expect(t.forecast).toEqual({
      remainingMD: 4,
      finish: '2026-12-31',
      planEnd: '2026-12-27',
      slipWeeks: 1,
    });
  });

  it('Epsilon: a quote and no stories, no closed dates and no history is basis none', () => {
    const t = totalsFor(2);
    expect(t.quotedMD).toBe(3);
    expect(t.rate).toMatchObject({ mdPerWeek: null, basis: 'none' });
    expect(t.forecast).toEqual({ remainingMD: 0, finish: null, planEnd: null, slipWeeks: null });
    expect(t.planned).toEqual([]);
  });

  it('Gamma: all closed in the asOf week itself: the 4-week rate is 0, and nothing remaining finishes at asOf', () => {
    const t = totalsFor(3);
    expect(t.rate).toMatchObject({ mdPerWeek: 0, basis: 'closed-dates' });
    expect(t.forecast.finish).toBe(asOf);
    expect(t.forecast.remainingMD).toBe(0);
    expect(t.headroomMD).toBe(4);
  });

  it('a plan nobody linked has no quote and no headroom', () => {
    const t = totalsFor(4);
    expect(t.quotedMD).toBeNull();
    expect(t.headroomMD).toBeNull();
    expect(t.forecast.planEnd).toBe('2026-12-31');
  });

  it('quotations with no quote (absent from the map) leave the group unquoted, not over by its backlog', () => {
    const t = groupTotals({
      group: groups[0],
      efforts,
      projectMD: new Map([['p6', 7]]), // only the descoped one is quoted
      projects,
      plans,
      stories: [],
      asOf,
    });
    expect(t.quotedMD).toBeNull();
    expect(t.headroomMD).toBeNull();
    expect(t.effort.backlogMD).toBe(18.5);
  });

  it('sums only the live quotations that carry a quote', () => {
    const t = groupTotals({
      group: groups[0],
      efforts,
      projectMD: new Map([['p2', 10]]), // p1 has none
      projects,
      plans,
      stories: [],
      asOf,
    });
    expect(t.quotedMD).toBe(10);
    expect(t.headroomMD).toBe(-8.5);
  });

  it('falls back to import history when no story carries a closed date', () => {
    const g = groups[0];
    const t = groupTotals({
      group: g,
      efforts,
      projectMD,
      projects,
      plans,
      stories: [],
      asOf,
      history: [
        { at: '2026-12-03', burnedMD: 1 },
        { at: '2026-12-10', burnedMD: 3 },
      ],
    });
    expect(t.rate).toMatchObject({ mdPerWeek: 2, basis: 'import-history', windowWeeks: 1 });
    // 13.5 / 2 = 6.75 weeks = 47.25 days -> 48 days after 17 Dec
    expect(t.forecast.finish).toBe('2027-02-03');
  });
});

describe('plannedTo', () => {
  it('counts leaf days to asOf inclusive, so a week the plan has not reached is zero', () => {
    // 8 MD over Thu 10 Dec .. Sun 13 Dec: 2 MD a day.
    const leaves = [leaf('a', '2026-12-10', '2026-12-13')];
    expect(plannedTo(8, leaves, '2026-12-07')).toBe(0); // the Monday before it starts
    expect(plannedTo(8, leaves, '2026-12-11')).toBe(4);
    expect(plannedTo(8, leaves, '2027-01-01')).toBe(8);
  });
  it('is null with no dated leaf', () => {
    expect(plannedTo(8, [leaf('a', null, null)], '2026-12-11')).toBeNull();
  });
});

describe('burnByEstimate', () => {
  // Two tranches of one name: Q4.26 at 100 MD and Q1-Q2.27 at 200 MD.
  const q4 = {
    id: 'q4',
    estimateMonths: ['2026-10', '2026-11', '2026-12'],
    descoped: false,
    quotedMD: 100,
  };
  const h1 = {
    id: 'h1',
    estimateMonths: ['2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06'],
    descoped: false,
    quotedMD: 200,
  };
  const used = (burned: number, qs = [q4, h1]) =>
    burnByEstimate(qs, burned).estimates.map((e) => [e.projectId, e.usedMD, e.status]);

  it('fills the earliest estimate up to its quote, then the next', () => {
    expect(used(60)).toEqual([
      ['q4', 60, 'in use'],
      ['h1', 0, 'not started'],
    ]);
    expect(used(100)).toEqual([
      ['q4', 100, 'used up'],
      ['h1', 0, 'not started'],
    ]);
    expect(used(160)).toEqual([
      ['q4', 100, 'used up'],
      ['h1', 60, 'in use'],
    ]);
    expect(burnByEstimate([q4, h1], 160).estimates[1]).toEqual({
      projectId: 'h1',
      months: h1.estimateMonths,
      descoped: false,
      quotedMD: 200,
      usedMD: 60,
      remainingMD: 140,
      overMD: 0,
      pct: 30,
      status: 'in use',
    });
  });

  it('keeps burn past every quote on the last estimate, as over with nothing remaining', () => {
    const [first, last] = burnByEstimate([q4, h1], 350).estimates;
    expect(first).toMatchObject({ usedMD: 100, overMD: 0, remainingMD: 0, status: 'used up' });
    expect(last).toMatchObject({
      usedMD: 250,
      overMD: 50,
      remainingMD: 0,
      pct: 125,
      status: 'over',
    });
  });

  it('orders by first month, then last month, then input order; no months last', () => {
    expect(used(60, [h1, q4]).map(([id]) => id)).toEqual(['q4', 'h1']);
    const short = { ...h1, id: 'short', estimateMonths: ['2026-10'], quotedMD: 10 };
    const twin = { ...short, id: 'twin' };
    const undated = { ...h1, id: 'undated', estimateMonths: [] };
    expect(used(15, [undated, q4, twin, short])).toEqual([
      ['twin', 10, 'used up'],
      ['short', 5, 'in use'],
      ['q4', 0, 'not started'],
      ['undated', 0, 'not started'],
    ]);
  });

  it('skips descoped and no-Estimate tranches; the overrun goes to the last that takes burn', () => {
    const descoped = { ...h1, id: 'd', descoped: true };
    const none = { ...h1, id: 'n', estimateMonths: ['2027-07'], quotedMD: null };
    const split = burnByEstimate([q4, descoped, none], 130);
    expect(split.estimates.map((e) => [e.projectId, e.usedMD, e.quotedMD, e.status])).toEqual([
      ['q4', 130, 100, 'over'],
      ['d', 0, null, 'descoped'],
      ['n', 0, null, 'no Estimate'],
    ]);
    expect(split.estimates[0].overMD).toBe(30);
    expect(split.estimates[2]).toMatchObject({ remainingMD: null, pct: null, overMD: 0 });
    expect(split.unallocatedMD).toBe(0);
  });

  it('leaves the whole burn unallocated when no quotation has quoted MD', () => {
    const split = burnByEstimate(
      [
        { ...q4, quotedMD: null },
        { ...h1, descoped: true },
      ],
      42.5,
    );
    expect(split.unallocatedMD).toBe(42.5);
    expect(split.estimates.every((e) => e.usedMD === 0)).toBe(true);
    expect(burnByEstimate([q4], 0).estimates[0].status).toBe('not started');
  });

  it("adds up to the burn, and its quotes to groupTotals' quote", () => {
    const projects = [
      { id: 'q4', name: 'Harbour', archived: false, descoped: false },
      { id: 'h1', name: 'Harbour', archived: false, descoped: false },
      { id: 'dx', name: 'Harbour', archived: false, descoped: true },
    ];
    const items = [
      story('a', { tags: ['Harbour'], effort: 70.1 }),
      story('b', { tags: ['Harbour'], effort: 80.2 }),
      story('c', { tags: ['Harbour'], effort: 9, state: 'Active' }),
    ];
    const report = matchStories(items, matchNames([], projects));
    const efforts = effortByName(items, report);
    const [group] = deliveryGroups([], [], projects);
    const projectMD = new Map([
      ['q4', 100],
      ['h1', 200],
      ['dx', 50],
    ]);
    const totals = groupTotals({
      group,
      efforts,
      projectMD,
      projects,
      plans: [],
      stories: items,
      asOf: '2026-12-17',
    });
    const split = burnByEstimate(
      [
        { ...q4, quotedMD: 100 },
        { ...h1, quotedMD: 200 },
        { id: 'dx', estimateMonths: ['2026-10'], descoped: true, quotedMD: 50 },
      ],
      totals.effort.burnedMD,
    );
    const usedSum = split.estimates.reduce((n, e) => n + e.usedMD, 0) + split.unallocatedMD;
    const quotedSum = split.estimates.reduce((n, e) => n + (e.quotedMD ?? 0), 0);
    expect(totals.effort.burnedMD).toBe(150.3);
    expect(usedSum).toBeCloseTo(totals.effort.burnedMD, 4);
    expect(quotedSum).toBe(totals.quotedMD);
  });
});
