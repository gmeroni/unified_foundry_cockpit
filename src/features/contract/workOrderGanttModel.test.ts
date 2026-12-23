// The Gantt's geometry, pinned. Positions are percentages of the horizon's DAYS,
// so every expectation here is a day count over a day count, written out.

import { describe, expect, it } from 'vitest';
import type { Project } from '@/domain/types';
import type { SowLine } from './contractModel';
import { barFacts, buildWoGantt, codeSideOf, dayOf, parseQuarterKey } from './workOrderGanttModel';

const TODAY = '2026-11-25';

function sow(over: Partial<SowLine> & Pick<SowLine, 'code'>): SowLine {
  return {
    projectCount: 0,
    projectNames: [],
    estimate: 0,
    credit: 0,
    override: null,
    effective: 0,
    overridden: false,
    owner: null,
    term: null,
    startDate: null,
    endDate: null,
    closed: false,
    ...over,
  };
}

function project(over: Partial<Project> & Pick<Project, 'id' | 'name'>): Project {
  return {
    estimateMonths: ['2026-07'],
    woByQuarter: {},
    archived: false,
    descoped: false,
    ...over,
  } as Project;
}

const days = (a: string, b: string) => dayOf(b) - dayOf(a);

describe('horizon', () => {
  const g = buildWoGantt({
    sows: [
      sow({
        code: 'A',
        startDate: '2026-02-10',
        endDate: '2026-08-31',
        term: 'Feb 2026 – Aug 2026',
      }),
    ],
    projects: [],
    today: TODAY,
  });

  it('pads out to whole quarters and covers today + 3 months', () => {
    // Earliest start is in Q1.26 -> axis opens 1 Jan 2026. Today + 3 months is
    // 25 Feb 2027, later than the 31 Aug end -> axis closes with Q1.27.
    expect(g.startIso).toBe('2026-01-01');
    expect(g.endIso).toBe('2027-03-31');
    expect(g.days).toBe(days('2026-01-01', '2027-04-01'));
    expect(g.monthCount).toBe(15);
    expect(g.quarters.map((q) => q.key)).toEqual(['Q1.26', 'Q2.26', 'Q3.26', 'Q4.26', 'Q1.27']);
    expect(g.years.map((y) => y.label)).toEqual(['2026', '2027']);
  });

  it('closes on the latest end when that is past today + 3 months', () => {
    const far = buildWoGantt({
      sows: [sow({ code: 'A', startDate: '2026-02-10', endDate: '2027-11-30' })],
      projects: [],
      today: TODAY,
    });
    expect(far.endIso).toBe('2027-12-31');
  });

  it('cells tile the axis: quarters and months sum to 100%', () => {
    const sum = (cs: { width: number }[]) =>
      Math.round(cs.reduce((s, c) => s + c.width, 0) * 100) / 100;
    expect(sum(g.quarters)).toBe(100);
    expect(sum(g.monthCells)).toBe(100);
    expect(sum(g.years)).toBe(100);
    expect(g.monthCells[0]).toMatchObject({ label: 'Jan', left: 0 });
  });
});

describe('bars', () => {
  const g = buildWoGantt({
    sows: [
      sow({
        code: 'A',
        startDate: '2026-02-10',
        endDate: '2026-08-31',
        term: 'Feb 2026 – Aug 2026',
        effective: 100,
      }),
      sow({ code: 'OPEN', startDate: '2026-10-01' }),
      sow({ code: 'OLD', startDate: '2026-01-01', endDate: '2026-03-31', closed: true }),
      sow({ code: 'NONE' }),
      sow({ code: 'ENDONLY', endDate: '2026-12-31' }),
    ],
    projects: [],
    today: TODAY,
  });
  const total = days('2026-01-01', '2027-04-01');
  const bar = (code: string) => [...g.open, ...g.closed].find((b) => b.code === code)!;

  it('places by the day, not the month', () => {
    const a = bar('A');
    expect(a.left).toBeCloseTo((days('2026-01-01', '2026-02-10') / total) * 100, 3);
    // 10 Feb to 31 Aug inclusive.
    expect(a.width).toBeCloseTo(((days('2026-02-10', '2026-08-31') + 1) / total) * 100, 3);
    expect(a.openEnded).toBe(false);
    expect(a.months).toBe(7);
  });

  it('runs an open-ended order to the end of the axis', () => {
    const o = bar('OPEN');
    expect(o.openEnded).toBe(true);
    expect(o.months).toBeNull();
    expect(o.left + o.width).toBeCloseTo(100, 3);
  });

  it('splits closed from open and keeps the order', () => {
    expect(g.open.map((b) => b.code)).toEqual(['A', 'OPEN']);
    expect(g.closed.map((b) => b.code)).toEqual(['OLD']);
  });

  it('lists orders with no start date as undated, end-only included', () => {
    expect(g.undated.map((u) => u.code)).toEqual(['NONE', 'ENDONLY']);
  });

  it('puts Today on the axis and flips its tag near the right edge', () => {
    expect(g.today!.left).toBeCloseTo((days('2026-01-01', TODAY) / total) * 100, 3);
    expect(g.today!.flip).toBe(false);
    const late = buildWoGantt({
      sows: [sow({ code: 'A', startDate: '2026-10-01', endDate: '2026-11-01' })],
      projects: [],
      today: '2026-11-25',
    });
    // Axis is Q4.26 + Q1.27: today is 55 of 181 days in -> still left.
    expect(late.today!.flip).toBe(false);
    const edge = buildWoGantt({
      sows: [sow({ code: 'A', startDate: '2026-01-01', endDate: '2026-12-31' })],
      projects: [],
      today: '2026-12-20',
    });
    // today + 3 months = 20 Mar 2027 -> axis ends 31 Mar 2027; 20 Dec is ~71%.
    expect(edge.today!.flip).toBe(false);
  });

  it('has no Today when it falls before the axis', () => {
    const future = buildWoGantt({
      sows: [sow({ code: 'A', startDate: '2028-01-01', endDate: '2028-06-30' })],
      projects: [],
      today: TODAY,
    });
    expect(future.today).toBeNull();
  });

  it('prints the code after the bar, before it when the end is at the edge, or not at all', () => {
    expect(codeSideOf(10, 60)).toBe('right');
    expect(codeSideOf(30, 100)).toBe('left');
    expect(codeSideOf(2, 100)).toBe('none');
    expect(bar('OPEN').codeSide).toBe('left');
  });

  it('says the facts, with no money in the sentence', () => {
    expect(barFacts(bar('A'))).toBe('A. Feb 2026 – Aug 2026, 7 months. 0 projects.');
    expect(barFacts(bar('OLD'))).toContain('Closed.');
  });
});

describe('empty', () => {
  it('is empty when no order has a start date, and still lists them as undated', () => {
    const g = buildWoGantt({
      sows: [sow({ code: 'X' }), sow({ code: 'Y' })],
      projects: [],
      today: TODAY,
    });
    expect(g.empty).toBe(true);
    expect(g.undated.map((u) => u.code)).toEqual(['X', 'Y']);
  });
});

describe('project strips', () => {
  const sows = [
    sow({ code: 'A', startDate: '2026-01-01', endDate: '2026-12-31' }),
    sow({ code: 'B', startDate: '2027-01-01', endDate: '2027-12-31' }),
  ];
  const projects = [
    project({
      id: 'p1',
      name: 'Zeta',
      estimateMonths: ['2026-07', '2026-10', '2027-01', '2027-04'],
      woByQuarter: { 'Q3.26': 'A', 'Q4.26': 'A', 'Q1.27': 'B' },
    }),
    project({
      id: 'p2',
      name: 'Alpha',
      estimateMonths: ['2026-07'],
      woByQuarter: { 'Q3.26': 'A' },
    }),
    project({
      id: 'p3',
      name: 'Elsewhere',
      estimateMonths: ['2026-07'],
      woByQuarter: { 'Q3.26': 'B' },
    }),
    project({
      id: 'p4',
      name: 'Gone',
      estimateMonths: ['2026-07'],
      woByQuarter: { 'Q3.26': 'A' },
      archived: true,
    }),
  ];
  const g = buildWoGantt({ sows, projects, today: TODAY });
  const a = g.open.find((b) => b.code === 'A')!;
  const b = g.open.find((x) => x.code === 'B')!;

  it('lists the live projects on the order, by name', () => {
    expect(a.projects.map((p) => p.name)).toEqual(['Alpha', 'Zeta']);
    expect(a.projectCount).toBe(2);
    expect(b.projects.map((p) => p.name)).toEqual(['Elsewhere', 'Zeta']);
  });

  it('classifies each quarter as this order, another order or pipeline', () => {
    const zeta = a.projects.find((p) => p.id === 'p1')!;
    expect(zeta.segs.map((s) => [s.quarter, s.kind, s.code])).toEqual([
      ['Q3.26', 'this', 'A'],
      ['Q4.26', 'this', 'A'],
      ['Q1.27', 'other', 'B'],
      ['Q2.27', 'pipeline', null],
    ]);
    const zetaOnB = b.projects.find((p) => p.id === 'p1')!;
    expect(zetaOnB.segs.map((s) => s.kind)).toEqual(['other', 'other', 'this', 'pipeline']);
  });

  it('places a quarter segment on the quarter boundaries', () => {
    const total = days('2026-01-01', '2028-01-01');
    const q4 = a.projects.find((p) => p.id === 'p1')!.segs[1]!;
    expect(q4.left).toBeCloseTo((days('2026-01-01', '2026-10-01') / total) * 100, 3);
    expect(q4.width).toBeCloseTo((days('2026-10-01', '2027-01-01') / total) * 100, 3);
  });

  it('parses quarter keys', () => {
    expect(parseQuarterKey('Q3.26')).toEqual({ q: 3, year: 2026 });
    expect(parseQuarterKey('2026-07')).toBeNull();
  });
});
