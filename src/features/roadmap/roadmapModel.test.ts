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
  initiativeLabel,
  lastContractedQuarter,
  mergedBarState,
  nameHead,
  nameStem,
  packLanes,
  pageOrder,
  quarterBands,
  segmentsFor,
  strongestKind,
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

// `initiative` is the page's default, so it is what most of this file asserts.
const LIVE = { showArchived: false, mode: 'initiative' } as const;
/** One bar per project — the old picture, now opt-in. */
const PER_PROJECT = { showArchived: false, mode: 'project' } as const;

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
    // `wos` and `startIndex` arrived with merged bars: one quarter of a merged
    // bar can hold two Work Orders, and `quarterKey` stopped being unique
    // within a bar. Spelled out in full rather than partially, because the
    // whole point of a `toEqual` here is that a new field cannot appear
    // unnoticed.
    expect(segments).toEqual([
      {
        quarterKey: 'Q4.26',
        kind: 'contracted',
        span: 3,
        wo: 'WO07',
        wos: ['WO07'],
        startIndex: 0,
      },
      { quarterKey: 'Q1.27', kind: 'pipeline', span: 3, wo: null, wos: [], startIndex: 3 },
    ]);
  });

  it('gives a mid-quarter start a short first segment', () => {
    const segments = segmentsFor(EARLY, EARLY.estimateMonths);
    expect(segments).toEqual([
      {
        quarterKey: 'Q2.26',
        kind: 'contracted',
        span: 2,
        wo: 'WO01',
        wos: ['WO01'],
        startIndex: 0,
      },
    ]);
  });

  it('keeps wo as the first of wos, so data-wo and the canvas are unchanged', () => {
    for (const segment of segmentsFor(CROSS, CROSS.estimateMonths)) {
      expect(segment.wo).toBe(segment.wos[0] ?? null);
    }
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

  // Local constructors, not 'Z' strings: the marker reads the reader's calendar
  // day, so a fixed UTC instant would test a different day in another timezone.
  it('places today inside the axis, on the day and not on the 1st', () => {
    const marker = todayMarker(months, new Date(2026, 8, 24, 12));
    expect(marker.position).toBe('inside');
    expect(marker.index).toBe(4); // 2026-05 + 4 => 2026-09
    expect(marker.fraction).toBeCloseTo(23 / 30, 5);
  });

  it('sits at the very left edge on the 1st of the first month', () => {
    const marker = todayMarker(months, new Date(2026, 4, 1, 0, 0));
    expect(marker).toMatchObject({ index: 0, fraction: 0, position: 'inside' });
  });

  it('stays inside its own column on the last day of the last month', () => {
    const marker = todayMarker(months, new Date(2027, 8, 30, 23));
    expect(marker.position).toBe('inside');
    expect(marker.index).toBe(months.length - 1);
    expect(marker.fraction).toBeLessThan(1);
  });

  it('reads the calendar day of the 1st just after local midnight, not the UTC day', () => {
    // 00:30 local on 1 Oct: the UTC day can still be 30 Sep in a timezone east
    // of UTC. The marker must be on Oct, at the left edge.
    const marker = todayMarker(months, new Date(2026, 9, 1, 0, 30));
    expect(marker.monthKey).toBe('2026-10');
    expect(marker.fraction).toBe(0);
  });

  it('reports before and after without an index, so no rule is drawn', () => {
    expect(todayMarker(months, new Date(2026, 0, 15, 12))).toMatchObject({
      index: null,
      position: 'before',
    });
    expect(todayMarker(months, new Date(2028, 0, 15, 12))).toMatchObject({
      index: null,
      position: 'after',
    });
    expect(todayMarker([], new Date(2026, 8, 24, 12)).index).toBeNull();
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
      mode: 'initiative',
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
      projectCount: 0,
      looseProjects: 0,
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
      .map(([name, startIndex, span]) => {
        // Built member-first, the way buildRoadmap does, so `members` holds the
        // row itself rather than being empty — `RoadmapRow.members` is
        // documented as never empty and a fixture that breaks the invariant is
        // a fixture that stops being evidence.
        const member = {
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
        };
        return {
          ...member,
          kind: 'project' as const,
          stem: nameStem(name),
          members: [member],
          mixedFunding: false,
          mixedState: false,
          lane: 0,
        };
      })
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

  describe('pageOrder', () => {
    // THE PAGE DOES NOT PACK. These live beside the packer because they share
    // its fixtures and because the PNG exporter still packs: `rows` stays in
    // packing order for it, and this is the order the page draws instead.
    const names = (rows: RoadmapRow[]) => rows.map((r) => r.name);

    it('draws earliest first, longest first on a tie', () => {
      const rows = rowsFor(['Late', 6, 2], ['Short', 0, 2], ['Long', 0, 5]);
      expect(names(pageOrder(rows))).toEqual(['Long', 'Short', 'Late']);
    });

    it('does not put two projects on one row because their months are free', () => {
      // Alpha and Bravo share a lane in the packer; the page never sees a lane.
      const rows = rowsFor(['Alpha', 0, 3], ['Bravo', 3, 3]);
      packLanes(rows, false);
      expect(rows.map((r) => r.lane)).toEqual([0, 0]);
      expect(pageOrder(rows)).toHaveLength(2);
    });

    it('keeps the parts of one initiative adjacent', () => {
      // With no shared lane to join them, adjacency is the only cue left that
      // "Upload Hub" and "Upload HUB - Q4.26" are one thing. A plain start sort
      // would put Filler between them.
      const rows = rowsFor(['Upload Hub', 0, 2], ['Filler', 2, 2], ['Upload HUB - Q4.26', 5, 2]);
      expect(names(pageOrder(rows))).toEqual(['Upload Hub', 'Upload HUB - Q4.26', 'Filler']);
    });

    it('sorts a group by its earliest member, not its latest', () => {
      const rows = rowsFor(['Upload Hub', 4, 2], ['Upload HUB - Q4.26', 9, 2], ['Other', 6, 1]);
      expect(names(pageOrder(rows))).toEqual(['Upload Hub', 'Upload HUB - Q4.26', 'Other']);
    });

    it('is the same as start order when every stem is distinct', () => {
      const rows = rowsFor(['Delta', 3, 2], ['Alpha', 0, 4], ['Charlie', 2, 3], ['Bravo', 0, 2]);
      expect(names(pageOrder(rows))).toEqual(names([...rows].sort(compareRows)));
    });

    it('returns a copy, leaving the packing order undisturbed', () => {
      const rows = rowsFor(['Upload Hub', 0, 2], ['Filler', 2, 2], ['Upload HUB - Q4.26', 5, 2]);
      const before = names(rows);
      pageOrder(rows);
      expect(names(rows)).toEqual(before);
    });
  });
});

// ---------------------------------------------------------------------------
// MERGING BY INITIATIVE
// ---------------------------------------------------------------------------
//
// THE SEED CANNOT SHOW ANY OF THIS, and neither can the fixture at the top of
// this file. The seed's eight names are Atlas, Beacon, Cinder, Delta, Ember,
// Fathom, Girder and Harbour — eight distinct stems — so in the new default mode
// it renders eight bars whether merging works or not, and `roadmap.test.tsx`'s
// bar count passes either way. `EARLY`/`CROSS`/`LATE` are disjoint too. That is
// the same trap that hid the AREAS bug and the quarter-scope bug, so the
// fixtures below exist for no other purpose than to make the feature
// observable.
//
// HUB_A and HUB_B reproduce the reported bug exactly: one stem, OVERLAPPING
// declared months, and DIFFERENT Work Orders in the same quarter. That last
// part is what makes the WO precedence testable rather than incidental.

const HUB_A = fxProject('hub-a', {
  name: 'Upload Hub',
  estimateMonths: ['2026-07', '2026-08', '2026-09'],
  woByQuarter: { 'Q3.26': 'WO06' },
  clientEstimate: 10_000,
});

const HUB_B = fxProject('hub-b', {
  name: 'Upload HUB - Aug + Sept Ops',
  estimateMonths: ['2026-07', '2026-08', '2026-09'],
  woByQuarter: { 'Q3.26': 'WO07' },
  clientEstimate: 17_000,
});

const HUB_C = fxProject('hub-c', {
  name: 'Upload HUB - Q4.26',
  estimateMonths: ['2026-10', '2026-11', '2026-12'],
  woByQuarter: { 'Q4.26': 'WO08' },
  clientEstimate: 27_000,
});

const HUBS = [HUB_A, HUB_B, HUB_C];

describe('merging by initiative', () => {
  it('draws one bar for three same-stem projects, spanning their union', () => {
    const model = buildRoadmap(HUBS, NO_ESTIMATES, [], LIVE);

    expect(model.rows).toHaveLength(1);
    const [row] = model.rows;
    expect(row.kind).toBe('initiative');
    expect(row.members).toHaveLength(3);
    // Jul..Dec 26 — the union, not any one member's horizon.
    expect(row.startIndex).toBe(0);
    expect(row.span).toBe(6);
    expect(row.firstMonth).toBe('2026-07');
    expect(row.lastMonth).toBe('2026-12');
    // ONE lane, which is the whole complaint: overlapping declared months meant
    // "Upload Hub" and "Upload HUB - Aug + Sept Ops" could not share one.
    expect(model.laneCount).toBe(1);
  });

  it('labels it with the anchor’s own name, never the stem', () => {
    const [row] = buildRoadmap(HUBS, NO_ESTIMATES, [], LIVE).rows;
    // The stem is lower-cased and cut at the first " - ", so it could never be
    // shown to anyone.
    expect(row.name).toBe('Upload Hub');
    expect(row.stem).toBe('upload hub');
  });

  it('sums no € at all, so the name heuristic cannot move a figure', () => {
    const [row] = buildRoadmap(HUBS, NO_ESTIMATES, [], LIVE).rows;
    // 10k + 17k + 27k is deliberately NOT computed. See nameStem's docblock:
    // this is the property that makes grouping on typed names tolerable.
    expect(row.clientEstimate).toBeNull();
    expect(row.members.map((m) => m.clientEstimate)).toEqual([10_000, 17_000, 27_000]);
  });

  it('names every Work Order in the quarter two members disagree about', () => {
    const [row] = buildRoadmap(HUBS, NO_ESTIMATES, [], LIVE).rows;
    const q3 = row.segments.find((s) => s.quarterKey === 'Q3.26')!;

    expect(q3.kind).toBe('contracted');
    // `wo` stays a single code so data-wo and the canvas are unchanged...
    expect(q3.wo).toBe('WO06');
    // ...and `wos` is how the tooltip tells the whole truth. WO06 first because
    // compareMembers puts "Upload Hub" ahead of "Upload HUB - Aug + Sept Ops".
    expect(q3.wos).toEqual(['WO06', 'WO07']);
    // Bar-level: every Work Order the initiative touches, so the tooltip that
    // names them all is complete. Three, not two — the old per-segment `wo`
    // collection would have missed WO07 entirely.
    expect(row.wos).toEqual(['WO06', 'WO07', 'WO08']);
  });

  it('keeps every member reachable, each with its own quarter to jump to', () => {
    const [row] = buildRoadmap(HUBS, NO_ESTIMATES, [], LIVE).rows;
    expect(row.members.map((m) => m.projectId)).toEqual(['hub-a', 'hub-b', 'hub-c']);
    // The Q4 member's own target, not the anchor's — this is what makes the
    // per-member hit zones in RoadmapRow.tsx worth having.
    expect(row.members[2].targetQuarter).toBe('Q4.26');
    expect(row.members[0].targetQuarter).toBe('Q3.26');
  });

  it('gives the same three projects three bars on two lanes in project mode', () => {
    // The old, complained-about picture, now something you ask for.
    const model = buildRoadmap(HUBS, NO_ESTIMATES, [], PER_PROJECT);
    expect(model.rows).toHaveLength(3);
    expect(model.laneCount).toBe(2);
  });

  it('leaves a lone project of its stem completely alone', () => {
    // Not merely "does not merge": it keeps `kind: 'project'` and its FULL
    // name. Relabelling "Gateway - Data Visualization" with its own stem would
    // throw away the half that identifies it.
    const gateway = fxProject('gw', {
      name: 'Gateway - Data Visualization',
      estimateMonths: ['2026-07', '2026-08', '2026-09'],
      woByQuarter: { 'Q3.26': 'WO05' },
      clientEstimate: 320_000,
    });
    const [row] = buildRoadmap([gateway], NO_ESTIMATES, [], LIVE).rows;
    expect(row.kind).toBe('project');
    expect(row.name).toBe('Gateway - Data Visualization');
    expect(row.clientEstimate).toBe(320_000);
  });
});

describe('a pause between two parts of an initiative', () => {
  const GAP_A = fxProject('gap-a', {
    name: 'Pulse',
    estimateMonths: ['2026-07', '2026-08', '2026-09'],
    woByQuarter: { 'Q3.26': 'WO06' },
  });
  const GAP_B = fxProject('gap-b', {
    name: 'Pulse - Later',
    estimateMonths: ['2027-01', '2027-02', '2027-03'],
    woByQuarter: {},
  });

  it('draws through it as a gap, not as unpriced', () => {
    const [row] = buildRoadmap([GAP_A, GAP_B], NO_ESTIMATES, [], LIVE).rows;

    expect(row.segments.map((s) => s.kind)).toEqual([
      'contracted', // Q3.26
      'gap', // Q4.26 — nobody is here
      'pipeline', // Q1.27
    ]);
    // `unpriced` would be a lie: that means "inside a horizon, carrying no
    // effort", and no member's horizon covers these months at all.
    expect(row.segments.some((s) => s.kind === 'unpriced')).toBe(false);
  });

  it('tiles the bar exactly, which the canvas divides by', () => {
    const [row] = buildRoadmap([GAP_A, GAP_B], NO_ESTIMATES, [], LIVE).rows;
    expect(row.segments.reduce((sum, s) => sum + s.span, 0)).toBe(row.span);
  });

  it('carries no Work Order across the pause', () => {
    const [row] = buildRoadmap([GAP_A, GAP_B], NO_ESTIMATES, [], LIVE).rows;
    const gap = row.segments.find((s) => s.kind === 'gap')!;
    expect(gap.wo).toBeNull();
    expect(gap.wos).toEqual([]);
  });
});

describe('a quarter only partly covered by the initiative', () => {
  // The assertion that pins the run-key change: `quarterKey` alone stopped
  // being enough to decide where one segment ends and the next begins.
  const SPLIT_A = fxProject('split-a', {
    name: 'Relay',
    estimateMonths: ['2026-07'],
    woByQuarter: { 'Q3.26': 'WO06' },
  });
  const SPLIT_B = fxProject('split-b', {
    name: 'Relay - Ops',
    estimateMonths: ['2026-09'],
    woByQuarter: { 'Q3.26': 'WO06' },
  });

  it('yields three segments inside ONE quarter, keyed by column', () => {
    const [row] = buildRoadmap([SPLIT_A, SPLIT_B], NO_ESTIMATES, [], LIVE).rows;

    expect(row.segments).toHaveLength(3);
    expect(row.segments.map((s) => s.quarterKey)).toEqual(['Q3.26', 'Q3.26', 'Q3.26']);
    expect(row.segments.map((s) => s.kind)).toEqual(['contracted', 'gap', 'contracted']);
    // Distinct startIndex is what lets React key them and the canvas place them.
    expect(row.segments.map((s) => s.startIndex)).toEqual([0, 1, 2]);
  });
});

describe('strongestKind', () => {
  it('ranks contracted over pipeline over unpriced', () => {
    expect(strongestKind(['unpriced', 'contracted', 'pipeline'])).toBe('contracted');
    expect(strongestKind(['unpriced', 'pipeline'])).toBe('pipeline');
    expect(strongestKind(['unpriced'])).toBe('unpriced');
  });

  it('answers gap only when nothing covered the month', () => {
    expect(strongestKind([])).toBe('gap');
    expect(strongestKind(['gap'])).toBe('gap');
    // A gap never wins against a real claim — it is not in the ranking.
    expect(strongestKind(['gap', 'unpriced'])).toBe('unpriced');
  });
});

describe('mergedBarState', () => {
  it('lets the most ALIVE member decide, which inverts barState on purpose', () => {
    expect(mergedBarState([{ state: 'live' }, { state: 'archived' }])).toBe('live');
    expect(mergedBarState([{ state: 'descoped' }, { state: 'archived' }])).toBe('descoped');
    expect(mergedBarState([{ state: 'archived' }, { state: 'archived' }])).toBe('archived');
    expect(mergedBarState([{ state: 'live' }, { state: 'descoped' }])).toBe('live');
  });

  it('flags the disagreement it flattens', () => {
    const descoped = fxProject('d-a', {
      name: 'Split',
      estimateMonths: ['2026-07', '2026-08', '2026-09'],
      descoped: true,
    });
    const live = fxProject('d-b', {
      name: 'Split - Two',
      estimateMonths: ['2026-10', '2026-11', '2026-12'],
    });
    const [row] = buildRoadmap([descoped, live], NO_ESTIMATES, [], LIVE).rows;
    // Greying the whole bar would visually delete a live project, so the state
    // stays `live` and the mix is surfaced instead.
    expect(row.state).toBe('live');
    expect(row.mixedState).toBe(true);
  });
});

describe('initiativeLabel', () => {
  it('keeps the part every member shares and drops the part they differ on', () => {
    // The case that made this a function rather than `anchor.name`: BOTH
    // members carry a suffix, so the anchor's name labels a Q4.26–Q4.27 bar
    // "FY26" — a date range the bar itself contradicts.
    expect(initiativeLabel(['D&A EDM Support - FY26', 'D&A EDM Support - FY27'])).toBe(
      'D&A EDM Support',
    );
  });

  it('does not reduce to the stem when the stem would lose the name', () => {
    // nameStem cuts at the FIRST separator, so both of these are "gateway".
    expect(
      initiativeLabel(['Gateway - Data Visualization', 'Gateway - Data Visualization - Extension']),
    ).toBe('Gateway - Data Visualization');
  });

  it('survives a person typing the same name two ways', () => {
    // Compared case-insensitively, or the shared prefix of "Upload Hub" and
    // "Upload HUB" is "Upload H" — which is not a word, let alone a name.
    expect(
      initiativeLabel(['Upload Hub', 'Upload HUB - Aug + Sept Ops', 'Upload HUB - Q4.26']),
    ).toBe('Upload Hub');
  });

  it('never ends mid-word or on a dangling separator', () => {
    expect(initiativeLabel(['Alpha One', 'Alpha Onyx'])).toBe('Alpha');
    expect(initiativeLabel(['Beta - X', 'Beta - Y'])).toBe('Beta');
  });

  it('falls back to the stem when the names share nothing', () => {
    expect(initiativeLabel(['Solo'])).toBe('Solo');
  });
});

describe('nameHead and nameStem', () => {
  it('keeps the casing for display and drops it for the key', () => {
    expect(nameHead('Upload HUB - Q4.26')).toBe('Upload HUB');
    expect(nameStem('Upload HUB - Q4.26')).toBe('upload hub');
  });

  it('cuts at the first separator only, and takes either dash', () => {
    expect(nameHead('Gateway - Data Visualization - Extension')).toBe('Gateway');
    expect(nameHead('D&A EDM Support – FY27')).toBe('D&A EDM Support');
    expect(nameHead('No Separator Here')).toBe('No Separator Here');
  });
});

describe('a member does not vote outside its own months', () => {
  it('does not let a project that ended decide a later quarter', () => {
    // THE RULE A FIRST DRAFT OMITS. Without the coverage gate in
    // mergedSegmentsFor, HUB_A's Q3.26 Work Order would colour Q1.27 too, and
    // the merged bar would claim a contract for months it was never in.
    const tail = fxProject('hub-d', {
      name: 'Upload HUB - FY27',
      estimateMonths: ['2027-01', '2027-02', '2027-03'],
      woByQuarter: {},
    });
    const [row] = buildRoadmap([HUB_A, tail], NO_ESTIMATES, [], LIVE).rows;

    const q1 = row.segments.find((s) => s.quarterKey === 'Q1.27')!;
    expect(q1.kind).toBe('pipeline');
    expect(q1.wo).toBeNull();
  });
});

describe('the caption counts projects, not rows', () => {
  it('keeps the denominator a project count after merging', () => {
    // `rows.length` is 1 here and the project count is 3. Reading the caption
    // off the rows would print "1 of 1 projects" over a chart drawn from three
    // of them — on the view whose job is stating the contract position, and in
    // the PNG that gets pasted into a deck.
    const model = buildRoadmap(HUBS, NO_ESTIMATES, [], LIVE);
    expect(model.rows).toHaveLength(1);
    expect(model.projectCount).toBe(3);
  });

  it('does not count a pause as an uncontracted quarter', () => {
    // `kind !== 'contracted'` used to decide this, and `gap` would have
    // inflated the numerator the moment bars could merge.
    const contracted = fxProject('c-a', {
      name: 'Solid',
      estimateMonths: ['2026-07', '2026-08', '2026-09'],
      woByQuarter: { 'Q3.26': 'WO06' },
    });
    const later = fxProject('c-b', {
      name: 'Solid - Two',
      estimateMonths: ['2027-01', '2027-02', '2027-03'],
      woByQuarter: { 'Q1.27': 'WO09' },
    });
    const model = buildRoadmap([contracted, later], NO_ESTIMATES, [], LIVE);
    expect(model.rows[0].segments.some((s) => s.kind === 'gap')).toBe(true);
    expect(model.looseProjects).toBe(0);
  });
});
