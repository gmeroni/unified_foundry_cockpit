// Every figure and every sentence the Roadmap says, pinned whole.
//
// GENERATED PROSE IS A CORRECTNESS SURFACE. docs/history/2026-10-stripi-redesign.md lists it fourth under
// what this work established the hard way: four sentences on the Cockpit were
// true and wrong, including one that sent a reader to staff a quarter with
// nothing to staff against. A claim assembled from live data is as capable of
// being false as a figure is, and it looks right in every screenshot ever
// taken of it. So the sentences are asserted here verbatim, against the
// committed seed and against two shapes the seed cannot express.
//
// THE SEED HAS NO TAIL, AND THAT IS THE CASE THAT CAUGHT A BUG. Its last
// contracted quarter is the only quarter on its axis, so cover reaches the
// right-hand edge of the field — while two of its eight project-quarters carry
// no Work Order at all. A first draft keyed the closing claim on "does
// anything run past the cut" alone and printed "Every quarter on the horizon
// is accounted for" over exactly that. Three of the tests below exist for that
// one sentence.
//
// THE FOOTING IS ASSERTED AS AN IDENTITY, not as a transcript of numbers: the
// four state rows must sum to the quarter's project count and the Total column
// to the horizon's, whatever the data is. A table that foots is the only
// reason a reader stops auditing it.

import { beforeEach, describe, expect, it } from 'vitest';
import { estimatedQuartersByProject, quarterKeyOf } from '@/engine';
import { useStore } from '@/state/store';
import {
  buildRoadmap,
  lastContractedQuarter,
  uncontractedTail,
  type RoadmapModel,
} from './roadmapModel';
import {
  buildRoadmapRead,
  coverByMonth,
  cutColumn,
  drawnMembers,
  rowMap,
  rowReadout,
  stateTable,
  type RoadmapRead,
} from './roadmapRead';
import { heroFigures } from './roadmapHero';

const s = () => useStore.getState();

beforeEach(() => {
  s().resetToSeed();
});

/** The model and the read, over whatever the store currently holds. */
function build(mode: 'project' | 'initiative' = 'initiative'): {
  model: RoadmapModel;
  read: RoadmapRead;
} {
  const d = s().data;
  const estimated = estimatedQuartersByProject(d.estimates, d.estimateRows);
  const model = buildRoadmap(d.projects, estimated, d.period.months, {
    showArchived: false,
    mode,
  });
  const lastContracted = lastContractedQuarter(d.projects);
  const tail = uncontractedTail(model, lastContracted);
  return { model, read: buildRoadmapRead(model, lastContracted, tail) };
}

/** Push the first `n` projects one quarter past the seed's cover. */
function widen(n = 3): void {
  for (const p of s().data.projects.slice(0, n)) {
    s().extendProjectHorizon(p.id, { edge: 'end', months: 3 });
  }
}

describe('the seed: cover reaches the edge, and the horizon is still not signed', () => {
  it('says so in the headline rather than claiming the horizon is clean', () => {
    const { read } = build();
    expect(read.headline).toBe('Two of eight projects have a quarter with no Work Order.');
    expect(read.lede).toBe(
      'Cover reaches Sep 26, the end of this horizon, but not every quarter inside it is signed: ' +
        'two project-quarters are priced or empty. The gaps are inside the picture, not past its right edge.',
    );
  });

  it('says so in the closing claim too, which is where the first draft lied', () => {
    const { read } = build();
    expect(read.statesClaim).toBe('Two project-quarters inside the cover have no Work Order');
  });

  it('and in the rail, which otherwise draws four zeroes beside a table of twos', () => {
    const { read } = build();
    expect(read.askScope).toBe('On this horizon');
    expect(read.railClaim).toBe(
      'Cover reaches Sep 26, and two project-quarters inside it are still open',
    );
    expect(read.askLines).toEqual([
      { label: 'Priced, not signed', value: '2' },
      { label: 'No effort priced', value: '0' },
      { label: 'Descoped or archived', value: '0' },
      { label: 'On a Work Order', value: '6' },
    ]);
    expect(read.askFoot).toEqual({ label: 'Projects affected', value: '2 of 8' });
    expect(read.askUnsigned).toBe(2);
  });

  it('collapses a one-quarter span in the eyebrow instead of saying it twice', () => {
    // 'Q3.26 to Q3.26' is wrong about the WRITING rather than about the
    // number, and a reader cannot tell which — so it reads as a broken
    // generator over a correct figure, which is the worse of the two.
    expect(build().read.eyebrow).toBe('Full horizon · Q3.26 · 3 months');
  });

  it('draws no cut rule, because there is no boundary inside the picture', () => {
    const { model, read } = build();
    expect(read.tail).toEqual([]);
    expect(read.cutIndex).toBeNull();
    expect(read.coverCut).toBe('');
    expect(read.fieldClaim).toBe('Three months, and no line to cross');
    // Not the same as "nothing is contracted": six of the eight are.
    expect(cutColumn(model, [])).toBeNull();
  });
});

describe('a horizon that runs past its cover', () => {
  it('states the crossing, the date and the ask', () => {
    widen();
    const { read } = build();
    expect(read.tail).toEqual(['Q4.26']);
    expect(read.headline).toBe('Three projects cross the same contract date.');
    expect(read.lede).toBe(
      'Cover ends Sep 26. Three project-quarters fall past it. One renegotiation, not three.',
    );
    // THE LABEL AND THE QUARTER TRAVEL AS A PAIR. Quotations scopes
    // its cards to the selected quarter, so a CTA naming one quarter beside a
    // handler selecting another is a button lying about where it goes.
    expect(read.ctaLabel).toBe('Price Q4.26');
    expect(read.ctaQuarter).toBe('Q4.26');
    expect(read.fieldClaim).toBe('Six months, and the cut-off is one straight line');
    expect(read.statesClaim).toBe('Cover goes to zero in Oct 26, and stays there');
  });

  it('puts the rule on the first uncovered month and nowhere else', () => {
    widen();
    const { model, read } = build();
    // Q3.26 is three axis columns, so the first month of Q4.26 is index 3.
    expect(read.cutIndex).toBe(3);
    expect(model.months[read.cutIndex!]).toBe('2026-10');
    expect(read.cutTag).toBe('Cover ends Sep 26');
    expect(read.coverCut).toBe('None after Sep 26');
  });

  it('names the Work Orders that run out there, which is the whole ask', () => {
    widen();
    const { read } = build();
    expect(read.railClaim).toBe('Three of eight projects need cover past Sep 26');
    expect(read.railNote).toMatch(/^SOW-A1 and SOW-B2 run out at Sep 26\./);
    expect(read.askScope).toBe('Past Sep 26');
    expect(read.askCoveredPct).toBe(0);
    expect(read.askCap).toBe(
      'Every project-quarter in this scope is unsigned. The bar is full because nothing is covered, not because everything is.',
    );
  });

  it('lists only the states that are actually there', () => {
    // '0 priced, 3 with no figure at all' reads out an empty bucket, and when
    // one state accounts for all of them the breakdown says the number twice.
    widen();
    expect(build().read.lede).not.toMatch(/\b0 /);
  });
});

describe('the cover strip', () => {
  it('counts one column per axis month, and one project per bar that covers it', () => {
    const { model, read } = build();
    expect(read.cover).toHaveLength(model.months.length);
    expect(read.cover.map((c) => c.signed)).toEqual([6, 6, 6]);
    expect(read.cover.map((c) => c.priced)).toEqual([2, 2, 2]);
    // Signed + priced + bare is every project whose horizon covers the month,
    // which is what the strip is scaled against.
    for (const month of read.cover) {
      expect(month.signed + month.priced + month.bare).toBe(month.total);
    }
    expect(read.coverPeak).toBe(8);
  });

  it('steps to zero at the cut rather than merely getting shorter', () => {
    widen();
    const { read } = build();
    expect(read.cover.slice(0, 3).every((c) => c.signed > 0)).toBe(true);
    expect(read.cover.slice(3).every((c) => c.signed === 0)).toBe(true);
  });

  it('is the state table s first row, counted by month instead of by quarter', () => {
    // THE JOIN BETWEEN THE TWO HALVES OF THE PAGE, and the caption claims it
    // in words. If this ever stops holding, the caption is a lie and nothing
    // else in the suite can see it.
    widen();
    const { model, read } = build();
    const contracted = read.stateRows.find((r) => r.state === 'contracted')!;
    expect(coverByMonth(model)).toEqual(read.cover);
    read.quarterKeys.forEach((quarterKey, q) => {
      const inQuarter = read.cover.filter((c) => quarterKeyOf(c.monthKey) === quarterKey);
      expect(inQuarter.length).toBeGreaterThan(0);
      // Within a quarter every month gives the same answer, because a
      // member's segments are cut at quarter boundaries — so the by-month
      // strip and the by-quarter row are one number at two resolutions, and
      // the caption under the table says exactly that.
      expect(new Set(inQuarter.map((c) => c.signed)).size).toBe(1);
      expect(contracted.cells[q]).toBe(inQuarter[0].signed);
    });
  });
});

describe('the state table foots', () => {
  it('in every column and in the total, on the seed', () => {
    const { read } = build();
    read.stateFoot.forEach((total, q) => {
      expect(read.stateRows.reduce((sum, row) => sum + row.cells[q], 0)).toBe(total);
    });
    expect(read.stateRows.reduce((sum, row) => sum + row.total, 0)).toBe(read.stateFootTotal);
    expect(read.statesCap).toContain('8 project-quarters in all');
  });

  it('and on a widened horizon, where three states are non-zero', () => {
    widen();
    const { read } = build();
    expect(read.stateFoot).toEqual([8, 3]);
    read.stateFoot.forEach((total, q) => {
      expect(read.stateRows.reduce((sum, row) => sum + row.cells[q], 0)).toBe(total);
    });
    expect(read.stateFootTotal).toBe(11);
  });

  it('counts every drawn project exactly once per quarter it covers, in both modes', () => {
    widen();
    // MERGING MUST NOT MOVE A COUNT. In initiative mode the bars are fewer;
    // the members are not, and the table counts members. A count that fell
    // when two names happened to share a stem would be the grouping heuristic
    // moving a figure, which is the one thing roadmapModel.nameStem's own
    // header forbids.
    const perProject = build('project').read;
    const perInitiative = build('initiative').read;
    expect(perInitiative.stateFoot).toEqual(perProject.stateFoot);
    expect(perInitiative.stateFootTotal).toBe(perProject.stateFootTotal);
  });

  it('labels the fourth row for what is in it', () => {
    expect(build().read.stateRows[3].label).toBe('Descoped');
    const project = s().data.projects[0];
    s().setProjectArchived(project.id, true);
    const d = s().data;
    const model = buildRoadmap(
      d.projects,
      estimatedQuartersByProject(d.estimates, d.estimateRows),
      d.period.months,
      { showArchived: true, mode: 'initiative' },
    );
    const { rows } = stateTable(model, ['Q3.26']);
    expect(rows[3].label).toBe('Descoped or archived');
  });

  it('names a quarter in the CTA exactly when it sends the picker to one', () => {
    // THE INVARIANT, ASSERTED OVER EVERY SHAPE THIS SCREEN TAKES. Project
    // Estimates scopes its cards to the selected quarter, so the pair has to
    // agree: a label that names Q4.26 beside a handler selecting anything
    // else — or nothing — is the button lying about where it goes, which is
    // the whole reason `PageHero.primary` grew an onClick beside its href.
    const shapes: RoadmapRead[] = [];
    shapes.push(build().read);
    widen();
    shapes.push(build().read);
    s().resetToSeed();
    for (const p of s().data.projects) s().setProjectQuarterWO(p.id, 'Q3.26', null);
    shapes.push(build().read);

    for (const read of shapes) {
      if (read.ctaQuarter === null) {
        expect(read.ctaLabel).not.toMatch(/Q\d\.\d\d/);
      } else {
        expect(read.ctaLabel).toMatch(new RegExp(`^Price ${read.ctaQuarter}( onward)?$`));
        // 'onward' exactly when there is more than one quarter to walk.
        expect(read.ctaLabel.endsWith(' onward')).toBe(read.tail.length > 1);
        expect(read.tail).toContain(read.ctaQuarter);
      }
    }
  });

  it('reddens exposure and the good news neither way', () => {
    const { read } = build();
    const negative = read.stateRows.filter((r) => r.negative).map((r) => r.state);
    // "On a Work Order" is the good news and "Descoped" is a decision somebody
    // already took; neither is a shortfall.
    expect(negative).toEqual(['pipeline', 'unpriced']);
  });
});

describe('the hero figures', () => {
  it('names a date, a proportion and two counts, and no euro anywhere', () => {
    widen();
    const { read } = build();
    const figs = heroFigures(read);
    expect(figs.map((f) => f.id)).toEqual([
      'cover-ends',
      'on-a-wo',
      'past-the-cut',
      'projects-crossing',
    ]);
    expect(figs[0].value).toBe('Sep 26');
    expect(figs[1].value).toBe('6');
    expect(figs[1].unit).toBe('of 11');
    expect(figs[2].value).toBe('3');
    expect(figs[2].negative).toBe(true);
    expect(figs[3].value).toBe('3');
    expect(figs[3].unit).toBe('of 8');
    expect(JSON.stringify(figs)).not.toContain('€');
  });

  it('does not redden a zero, because a clean horizon is not a shortfall', () => {
    const figs = heroFigures(build().read);
    expect(figs[2].value).toBe('0');
    expect(figs[2].negative).toBe(false);
  });

  it('says so in words when nothing is contracted at all', () => {
    for (const p of s().data.projects) s().setProjectQuarterWO(p.id, 'Q3.26', null);
    const { read } = build();
    expect(read.headline).toBe('Nothing on this horizon is on a Work Order.');
    expect(heroFigures(read)[0].value).toBe('Not yet');
    expect(read.ctaLabel).toBe('Price the horizon');
    // No quarter to name: nothing is contracted, so there is no first
    // uncovered quarter to send the picker to.
    expect(read.ctaQuarter).toBeNull();
    // And still no rule: the boundary is the left edge of the field, which is
    // not a boundary the picture contains.
    expect(read.cutIndex).toBeNull();
  });
});

describe('the row readout', () => {
  it('counts a member s own quarters, not the merged bar s segments', () => {
    const { model } = build();
    const row = model.rows.find((r) => r.segments.some((seg) => seg.kind === 'contracted'))!;
    expect(rowReadout(row)).toBe('1 signed');
  });

  it('says what a bar is rather than counting it, once it is off the plan', () => {
    const project = s().data.projects[0];
    s().updateProject(project.id, { descoped: true });
    const { model } = build();
    const row = model.rows.find((r) => r.projectId === project.id)!;
    expect(rowReadout(row)).toBe('descoped');
  });
});

describe('the row map', () => {
  it('puts the bars under the header and the cover strip under the bars', () => {
    // Spelled once, because `order + HEADER_ROWS + 2` at six call sites is how
    // the previous version shipped a `1 / -1` that collapsed to one row.
    const rows = rowMap(5);
    expect(rows.marker).toBe(4);
    expect(rows.firstBar).toBe(5);
    expect(rows.barRow(0)).toBe(5);
    expect(rows.barRow(4)).toBe(9);
    expect(rows.coverCaption).toBe(10);
    expect(rows.coverBar).toBe(11);
    expect(rows.coverCount).toBe(12);
    expect(rows.total).toBe(12);
  });

  it('grows by one row per bar and by nothing else', () => {
    // THE POINT OF THE REWRITE: 23 bars are 23 rows. The old map was fed the
    // packed lane count (~8), which is what let bars share a row.
    expect(rowMap(23).coverCaption - rowMap(8).coverCaption).toBe(15);
    expect(rowMap(23).total - rowMap(23).coverCaption).toBe(2);
  });

  it('puts month 0 in column 2, because column 1 is the name gutter', () => {
    // A bar placed at `index + 1` lands one month early — under the wrong
    // header and a column short of the cut — and nothing throws.
    const rows = rowMap(1);
    expect(rows.col(0)).toBe(2);
    expect(rows.col(14)).toBe(16);
  });
});

describe('what the read reads', () => {
  it('sees every project in both modes, which is what the counts depend on', () => {
    widen();
    const byProject = drawnMembers(build('project').model)
      .map((m) => m.projectId)
      .sort();
    const byInitiative = drawnMembers(build('initiative').model)
      .map((m) => m.projectId)
      .sort();
    expect(byInitiative).toEqual(byProject);
    expect(byProject).toHaveLength(s().data.projects.length);
  });
});
