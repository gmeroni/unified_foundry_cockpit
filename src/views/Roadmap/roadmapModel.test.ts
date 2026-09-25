// The Roadmap's arithmetic, on a fixture the seed cannot provide.
//
// src/state/seed.generated.json is ONE quarter — Q3.26, eight projects, no year
// crossing, every project contracted. It can express none of what this page is
// for, and that gap is not hypothetical: it is why `'Q1.27' < 'Q4.26'` sorted
// wrong in the Demand view for months before 16a005f caught it. So the fixture
// below deliberately carries a partial leading quarter, a gap between projects,
// a bar that crosses the year AND the contract boundary, and an archived project
// whose months are outside the union everything else is built from.

import { describe, expect, it } from 'vitest';
import { fxProject } from '@/test/fixtures';
import {
  axisMonths,
  barState,
  buildRoadmap,
  captionParts,
  compareQuarterKeys,
  compareRows,
  fyBands,
  lastContractedQuarter,
  nameStem,
  packLanes,
  quarterBands,
  segmentsFor,
  todayMarker,
  uncontractedTail,
  type RoadmapRow,
} from './roadmapModel';

// Q2.26 clipped to two months: the axis starts mid-quarter.
const EARLY = fxProject('p-early', {
  name: 'Early',
  estimateMonths: ['2026-05', '2026-06'],
  woByQuarter: { 'Q2.26': 'WO01' },
  clientEstimate: 40_000,
});

// Crosses the year AND the contract boundary: Q4.26 is on a WO, Q1.27 is not.
const CROSS = fxProject('p-cross', {
  name: 'Crossing',
  estimateMonths: ['2026-10', '2026-11', '2026-12', '2027-01', '2027-02', '2027-03'],
  woByQuarter: { 'Q4.26': 'WO07' },
  clientEstimate: 240_000,
});

// After a three-month hole (2027-04..06) that no project occupies.
const LATE = fxProject('p-late', {
  name: 'Late',
  estimateMonths: ['2027-07', '2027-08', '2027-09'],
  woByQuarter: {},
});

const PROJECTS = [EARLY, CROSS, LATE];
const NO_ESTIMATES = new Map<string, Set<string>>();

/** Every quarter each project spans, as if all of it were priced. */
function allPriced(): Map<string, Set<string>> {
  return new Map([
    ['p-early', new Set(['Q2.26'])],
    ['p-cross', new Set(['Q4.26', 'Q1.27'])],
    ['p-late', new Set(['Q3.27'])],
  ]);
}

const LIVE = { showArchived: false, groupContinuations: true } as const;

describe('axisMonths', () => {
  it('fills the hole between two projects rather than skipping the columns', () => {
    const months = axisMonths(PROJECTS);
    expect(months[0]).toBe('2026-05');
    expect(months[months.length - 1]).toBe('2027-09');
    // 2026-05 .. 2027-09 inclusive.
    expect(months).toHaveLength(17);
    // The gap nothing is staffed in is still three real columns.
    expect(months).toContain('2027-04');
    expect(months).toContain('2027-05');
    expect(months).toContain('2027-06');
  });

  it('is empty with no projects and no fallback, and the fallback otherwise', () => {
    expect(axisMonths([])).toEqual([]);
    expect(axisMonths([], ['2026-07', '2026-08', '2026-09'])).toEqual([
      '2026-07',
      '2026-08',
      '2026-09',
    ]);
  });
});

describe('bands', () => {
  it('clips the leading quarter to the months the axis actually has', () => {
    const months = axisMonths(PROJECTS);
    const bands = quarterBands(months);
    expect(bands[0]).toMatchObject({ key: 'Q2.26', startIndex: 0, span: 2 });
    expect(bands[1]).toMatchObject({ key: 'Q3.26', startIndex: 2, span: 3 });
  });

  it('covers every column exactly once', () => {
    const months = axisMonths(PROJECTS);
    const sum = (bs: { span: number }[]) => bs.reduce((n, b) => n + b.span, 0);
    expect(sum(quarterBands(months))).toBe(months.length);
    expect(sum(fyBands(months))).toBe(months.length);
  });

  it('splits the fiscal years at the calendar year', () => {
    const bands = fyBands(axisMonths(PROJECTS));
    expect(bands.map((b) => b.label)).toEqual(['FY26', 'FY27']);
    // 2026-05..2026-12 is eight months; 2027-01..2027-09 is nine.
    expect(bands.map((b) => b.span)).toEqual([8, 9]);
  });
});

describe('compareQuarterKeys', () => {
  it('puts Q4.26 before Q1.27, which a lexical sort does not', () => {
    expect(['Q1.27', 'Q4.26'].sort(compareQuarterKeys)).toEqual(['Q4.26', 'Q1.27']);
    expect(['Q1.27', 'Q4.26'].sort()).toEqual(['Q1.27', 'Q4.26']);
  });
});

describe('segmentsFor', () => {
  it('breaks a bar at the quarter boundary and carries the WO', () => {
    const segments = segmentsFor(CROSS, CROSS.estimateMonths);
    expect(segments).toEqual([
      { quarterKey: 'Q4.26', kind: 'contracted', span: 3, wo: 'WO07' },
      { quarterKey: 'Q1.27', kind: 'pipeline', span: 3, wo: null },
    ]);
  });

  it('gives a mid-quarter start a short first segment', () => {
    const segments = segmentsFor(EARLY, EARLY.estimateMonths);
    expect(segments).toEqual([{ quarterKey: 'Q2.26', kind: 'contracted', span: 2, wo: 'WO01' }]);
  });

  it('calls a horizon quarter with no priced effort unpriced, not pipeline', () => {
    const priced = new Set(['Q4.26']);
    const segments = segmentsFor(CROSS, CROSS.estimateMonths, priced);
    expect(segments.map((s) => s.kind)).toEqual(['contracted', 'unpriced']);
  });

  it('does not paint the bar unpriced when the caller supplied no index at all', () => {
    expect(segmentsFor(LATE, LATE.estimateMonths).map((s) => s.kind)).toEqual(['pipeline']);
  });
});

describe('barState', () => {
  it('lets archived beat descoped', () => {
    expect(barState({ archived: true, descoped: true })).toBe('archived');
    expect(barState({ archived: false, descoped: true })).toBe('descoped');
    expect(barState({ archived: false, descoped: false })).toBe('live');
  });
});

describe('todayMarker', () => {
  const months = axisMonths(PROJECTS);

  it('places today inside the axis, on the day and not on the 1st', () => {
    const marker = todayMarker(months, new Date('2026-09-24T12:00:00Z'));
    expect(marker.position).toBe('inside');
    expect(marker.index).toBe(4); // 2026-05 + 4 => 2026-09
    expect(marker.fraction).toBeCloseTo(23 / 30, 5);
  });

  it('sits at the very left edge on the 1st of the first month', () => {
    const marker = todayMarker(months, new Date('2026-05-01T00:00:00Z'));
    expect(marker).toMatchObject({ index: 0, fraction: 0, position: 'inside' });
  });

  it('stays inside its own column on the last day of the last month', () => {
    const marker = todayMarker(months, new Date('2027-09-30T23:00:00Z'));
    expect(marker.position).toBe('inside');
    expect(marker.index).toBe(months.length - 1);
    expect(marker.fraction).toBeLessThan(1);
  });

  it('reports before and after without an index, so no rule is drawn', () => {
    expect(todayMarker(months, new Date('2026-01-15T00:00:00Z'))).toMatchObject({
      index: null,
      position: 'before',
    });
    expect(todayMarker(months, new Date('2028-01-15T00:00:00Z'))).toMatchObject({
      index: null,
      position: 'after',
    });
    expect(todayMarker([], new Date('2026-09-24T00:00:00Z')).index).toBeNull();
  });
});

describe('buildRoadmap', () => {
  it('places each bar on the column its first month occupies', () => {
    const model = buildRoadmap(PROJECTS, allPriced(), [], LIVE);
    expect(model.rows.map((r) => [r.name, r.startIndex, r.span])).toEqual([
      ['Early', 0, 2],
      ['Crossing', 5, 6],
      ['Late', 14, 3],
    ]);
  });

  it('does not mutate the array it is given', () => {
    const input = [LATE, EARLY, CROSS];
    const before = input.map((p) => p.id);
    buildRoadmap(input, NO_ESTIMATES, [], LIVE);
    expect(input.map((p) => p.id)).toEqual(before);
  });

  it('hides archived projects and widens the axis when they are shown', () => {
    const shelved = fxProject('p-shelved', {
      name: 'Shelved',
      estimateMonths: ['2027-11', '2027-12'],
      archived: true,
    });
    const all = [...PROJECTS, shelved];
    const hidden = buildRoadmap(all, NO_ESTIMATES, [], LIVE);
    expect(hidden.rows.map((r) => r.name)).not.toContain('Shelved');
    expect(hidden.months).toHaveLength(17);

    const shown = buildRoadmap(all, NO_ESTIMATES, [], {
      showArchived: true,
      groupContinuations: true,
    });
    expect(shown.rows.map((r) => r.name)).toContain('Shelved');
    // 2026-05 .. 2027-12.
    expect(shown.months).toHaveLength(20);
    const row = shown.rows.find((r) => r.name === 'Shelved');
    expect(row?.state).toBe('archived');
    expect(row?.startIndex).toBe(18);
  });

  it('collects the Work Orders a bar touches, in order, without duplicates', () => {
    const twoWos = fxProject('p-two', {
      name: 'Two',
      estimateMonths: ['2026-07', '2026-08', '2026-09', '2026-10'],
      woByQuarter: { 'Q3.26': 'WO02', 'Q4.26': 'WO02' },
    });
    const model = buildRoadmap([twoWos], NO_ESTIMATES, [], LIVE);
    expect(model.rows[0].wos).toEqual(['WO02']);
    expect(model.rows[0].segments.map((s) => s.span)).toEqual([3, 1]);
  });

  it('targets the first PRICED quarter, chronologically, for the deep link', () => {
    const priced = new Map([['p-cross', new Set(['Q1.27', 'Q4.26'])]]);
    const model = buildRoadmap([CROSS], priced, [], LIVE);
    expect(model.rows[0].targetQuarter).toBe('Q4.26');
  });

  it('falls back to the first quarter of the horizon when nothing is priced', () => {
    const model = buildRoadmap([CROSS], NO_ESTIMATES, [], LIVE);
    expect(model.rows[0].targetQuarter).toBe('Q4.26');
  });

  it('is empty, with no bands, when there is nothing to show', () => {
    expect(buildRoadmap([], NO_ESTIMATES, [], LIVE)).toEqual({
      months: [],
      fyBands: [],
      quarterBands: [],
      rows: [],
      laneCount: 0,
      continuations: [],
    });
  });
});

describe('the headline fact', () => {
  it('finds the last contracted quarter chronologically, not lexically', () => {
    expect(lastContractedQuarter(PROJECTS)).toBe('Q4.26');
  });

  it('ignores an archived project holding a later Work Order', () => {
    const shelved = fxProject('p-shelved', {
      estimateMonths: ['2027-07'],
      woByQuarter: { 'Q3.27': 'WO09' },
      archived: true,
    });
    expect(lastContractedQuarter([...PROJECTS, shelved])).toBe('Q4.26');
  });

  it('names the quarters after the contract runs out', () => {
    const model = buildRoadmap(PROJECTS, allPriced(), [], LIVE);
    expect(uncontractedTail(model, 'Q4.26')).toEqual(['Q1.27', 'Q2.27', 'Q3.27']);
    expect(uncontractedTail(model, null)).toHaveLength(6);
  });
});

describe('captionParts', () => {
  const plain = (parts: { text: string }[]) => parts.map((p) => p.text).join('');

  it('names the uncontracted tail when there is one', () => {
    const model = buildRoadmap(PROJECTS, allPriced(), [], LIVE);
    const text = plain(captionParts(model, 'Q4.26', uncontractedTail(model, 'Q4.26')));
    expect(text).toBe(
      'Contracted through Q4.26. The 3 quarters after it — Q1.27, Q2.27, Q3.27 — are on no ' +
        'Work Order at all.',
    );
  });

  it('does NOT claim full coverage when the last quarter is only partly contracted', () => {
    // EARLY is on WO01 in Q2.26; a sibling in the same quarter is on nothing.
    // `tail` is empty here, and a caption keyed only on `tail` would say "every
    // project is on a Work Order" over a page showing a pipeline bar.
    const loose = fxProject('p-loose', { name: 'Loose', estimateMonths: ['2026-05', '2026-06'] });
    const model = buildRoadmap([EARLY, loose], NO_ESTIMATES, [], LIVE);
    expect(uncontractedTail(model, 'Q2.26')).toEqual([]);
    expect(plain(captionParts(model, 'Q2.26', []))).toBe(
      'Contracted through Q2.26, but not completely: 1 of 2 projects have quarters with no ' +
        'Work Order behind them.',
    );
  });

  it('says so plainly when everything is covered, and when nothing is', () => {
    const covered = buildRoadmap([EARLY], NO_ESTIMATES, [], LIVE);
    expect(plain(captionParts(covered, 'Q2.26', []))).toBe(
      'Every project is on a Work Order, through Q2.26.',
    );
    const none = buildRoadmap([LATE], NO_ESTIMATES, [], LIVE);
    expect(plain(captionParts(none, null, uncontractedTail(none, null)))).toBe(
      'Nothing is on a Work Order yet. Every bar below is pipeline.',
    );
  });

  it('emphasises the quarter and the count, and nothing else', () => {
    const model = buildRoadmap(PROJECTS, allPriced(), [], LIVE);
    const strong = captionParts(model, 'Q4.26', uncontractedTail(model, 'Q4.26'))
      .filter((p) => p.strong)
      .map((p) => p.text);
    expect(strong).toEqual(['Q4.26', '3 quarters']);
  });
});

describe('nameStem', () => {
  it('reads three spellings of Upload Hub as one initiative', () => {
    const names = ['Upload Hub', 'Upload HUB - Aug + Sept Ops', 'Upload HUB - Q4.26'];
    expect(new Set(names.map(nameStem)).size).toBe(1);
    expect(nameStem(names[0])).toBe('upload hub');
  });

  it('splits at the FIRST separator, and takes either dash', () => {
    expect(nameStem('Gateway - Data Visualization - Extension')).toBe('gateway');
    expect(nameStem('Gateway – Data Reporting')).toBe('gateway');
    expect(nameStem('CORTEX - Phase 1')).toBe('cortex');
  });

  it('leaves a hyphen that is not a separator alone', () => {
    // No surrounding spaces, so it is part of the name rather than a suffix.
    expect(nameStem('Multi-Channel Rollout')).toBe('multi-channel rollout');
    expect(nameStem('  NSV  ')).toBe('nsv');
  });

  it('does not collapse two genuinely different initiatives', () => {
    expect(nameStem('D&A EDM Support - FY27')).not.toBe(nameStem('D&A Core Assets - support'));
  });
});

describe('packLanes', () => {
  /** Rows are only ever packed after `compareRows`, so build them sorted. */
  function rowsFor(...specs: [name: string, start: number, span: number][]): RoadmapRow[] {
    return specs
      .map(([name, startIndex, span]) => ({
        projectId: name,
        name,
        fundingSource: 'D&A' as const,
        clientEstimate: null,
        state: 'live' as const,
        startIndex,
        span,
        segments: [],
        wos: [],
        firstMonth: '2026-01' as const,
        lastMonth: '2026-01' as const,
        targetQuarter: 'Q1.26',
        stem: nameStem(name),
        lane: 0,
      }))
      .sort(compareRows);
  }

  it('puts two non-overlapping projects on one lane', () => {
    const rows = rowsFor(['Alpha', 0, 3], ['Bravo', 3, 3]);
    const { laneCount } = packLanes(rows, false);
    expect(laneCount).toBe(1);
    expect(rows.map((r) => r.lane)).toEqual([0, 0]);
  });

  it('opens a second lane only when the months actually collide', () => {
    const rows = rowsFor(['Alpha', 0, 4], ['Bravo', 2, 4], ['Charlie', 8, 2]);
    const { laneCount } = packLanes(rows, false);
    expect(laneCount).toBe(2);
    // Charlie clears Alpha, so it goes back to lane 0 rather than opening a third.
    expect(rows.find((r) => r.name === 'Charlie')?.lane).toBe(0);
  });

  it('keeps an initiative on one lane when grouping is on', () => {
    // Filler would otherwise take lane 0 and push the continuation down.
    const rows = rowsFor(['Upload Hub', 0, 2], ['Filler', 2, 2], ['Upload HUB - Q4.26', 5, 2]);
    packLanes(rows, true);
    const lane = (name: string) => rows.find((r) => r.name === name)!.lane;
    expect(lane('Upload HUB - Q4.26')).toBe(lane('Upload Hub'));
  });

  it('reports the gap between two parts of one initiative', () => {
    const rows = rowsFor(['Upload Hub', 0, 2], ['Upload HUB - Q4.26', 5, 2]);
    const { continuations } = packLanes(rows, true);
    expect(continuations).toEqual([{ lane: 0, startIndex: 2, span: 3, stem: 'upload hub' }]);
  });

  it('reports no run when the two parts abut', () => {
    const rows = rowsFor(['Upload Hub', 0, 3], ['Upload HUB - Q4.26', 3, 3]);
    expect(packLanes(rows, true).continuations).toEqual([]);
  });

  it('cannot merge an initiative whose parts OVERLAP, which is why it is safe', () => {
    // The grouping is a preference inside the packer, never a constraint: two
    // bars that share a stem and collide in time still take separate lanes, so
    // an over-eager stem costs a lane assignment and never a wrong picture.
    const rows = rowsFor(['Upload Hub', 0, 4], ['Upload HUB - Q4.26', 2, 4]);
    const { laneCount, continuations } = packLanes(rows, true);
    expect(laneCount).toBe(2);
    expect(continuations).toEqual([]);
  });

  it('is a no-op on grouping when the switch is off', () => {
    const rows = rowsFor(['Upload Hub', 0, 2], ['Filler', 2, 2], ['Upload HUB - Q4.26', 5, 2]);
    packLanes(rows, false);
    // First-fit puts the continuation on lane 0 anyway here; what must be gone
    // is the CLAIM that it is a continuation.
    expect(packLanes(rows, false).continuations).toEqual([]);
  });
});
