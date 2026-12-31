// The Cockpit's headline is a SENTENCE COMPUTED FROM THE DATA, and a sentence
// is the one kind of output that is worthless if it is wrong — a hardcoded
// claim over a live grid looks correct in every screenshot ever taken of it.
// So the claim is tested, including the branch nobody looks at: what it says
// when the quarter is clean.
//
// The first case reproduces design/mockups/01-overview-stripi.html cell for
// cell, so "September is short three skills" is a thing this code DERIVES
// rather than a thing the mockup asserted and the app copied.

import { describe, expect, it } from 'vitest';
import type { MonthKey, SkillProfile } from '@/domain/types';
import type { GapCell } from '@/engine';
import { TOLERANCE, buildCockpitModel, gapBand, monthName } from './cockpitModel';
import { countWord } from '@/lib/words';

const MONTHS: MonthKey[] = ['2026-07', '2026-08', '2026-09'];

const skill = (id: string, name: string, order: number): SkillProfile => ({
  id,
  name,
  premiumFlex: false,
  order,
});

/** supply and demand per month, in MONTHS order. */
function cells(rows: Record<string, [supply: number, demand: number][]>): GapCell[] {
  const out: GapCell[] = [];
  for (const [skillProfileId, months] of Object.entries(rows)) {
    months.forEach(([supplyFTE, demandFTE], i) => {
      out.push({
        skillProfileId,
        monthKey: MONTHS[i],
        supplyFTE,
        demandFTE,
        gap: supplyFTE - demandFTE,
      });
    });
  }
  return out;
}

const build = (args: {
  gapCells: GapCell[];
  skills: SkillProfile[];
  rosterCount?: number;
  projectCount?: number;
}) =>
  buildCockpitModel({
    quarterKey: 'Q3.26',
    months: MONTHS,
    skills: args.skills,
    gapCells: args.gapCells,
    rosterCount: args.rosterCount ?? 12,
    projectCount: args.projectCount ?? 8,
  });

describe('gapBand', () => {
  it('draws nothing inside the tolerance band, in either direction', () => {
    expect(gapBand(0)).toBe(0);
    expect(gapBand(-TOLERANCE)).toBe(0);
    expect(gapBand(TOLERANCE)).toBe(0);
    expect(gapBand(0.49)).toBe(0);
  });

  it('is absolute, not relative to the worst cell on screen', () => {
    // The bug this replaced: the same gap changed step when the quarter did.
    expect(gapBand(-1.2)).toBe(-2);
    expect(gapBand(-1.2)).toBe(gapBand(-1.2));
    // A -1.2 beside a -5 and a -1.2 beside a -1.3 are the same mark.
  });

  it('steps the shortfall side three deep and the surplus side two', () => {
    expect(gapBand(-0.51)).toBe(-1);
    expect(gapBand(-1)).toBe(-2);
    expect(gapBand(-2)).toBe(-3);
    expect(gapBand(-9)).toBe(-3);
    expect(gapBand(0.51)).toBe(1);
    expect(gapBand(1.01)).toBe(2);
    expect(gapBand(9)).toBe(2);
  });
});

describe('the headline', () => {
  // The reference screen, cell for cell.
  const reference = () =>
    build({
      skills: [
        skill('sa', 'Solution Architect', 1),
        skill('se', 'Senior Engineer', 2),
        skill('e', 'Engineer', 3),
        skill('je', 'Junior Engineer', 4),
        skill('de', 'Data Engineer', 5),
        skill('te', 'Test Engineer', 6),
      ],
      gapCells: cells({
        sa: [
          [1.1, 1],
          [1, 1],
          [1, 1.4],
        ],
        se: [
          [2, 2.4],
          [2, 3],
          [2, 4.2],
        ],
        e: [
          [3, 2.7],
          [3, 4],
          [3, 5.3],
        ],
        je: [
          [1, 0],
          [1, 0.6],
          [1, 0.5],
        ],
        de: [
          [0.96, 1.46],
          [0.96, 1.76],
          [0.96, 1.16],
        ],
        te: [
          [0.88, 0.78],
          [0.88, 1.18],
          [0.88, 1.88],
        ],
      }),
    });

  it('names the month with the most short skills and counts them in words', () => {
    expect(reference().headline).toBe('September is short three skills.');
  });

  it('breaks a tie on short-skill count with the worst net gap', () => {
    // August and September each have exactly one skill outside the band;
    // September's miss is bigger, so September is the month worth naming.
    const model = build({
      skills: [skill('a', 'A', 1)],
      gapCells: cells({
        a: [
          [1, 1],
          [1, 2],
          [1, 3],
        ],
      }),
    });
    expect(model.headline).toBe('September is short one skill.');
  });

  it('still makes a CLAIM when the quarter is clean, not a label', () => {
    const model = build({
      skills: [skill('a', 'A', 1), skill('b', 'B', 2)],
      gapCells: cells({
        a: [
          [1, 1],
          [1, 1.2],
          [1, 0.8],
        ],
        b: [
          [2, 2],
          [2, 2],
          [2, 2],
        ],
      }),
    });
    expect(model.focusMonth).toBeNull();
    expect(model.headline).toBe('Q3.26 is covered in every skill and every month.');
    // It is a claim about the data, so it must also be true.
    expect(model.shortCells).toBe(0);
    expect(model.slackCells).toBe(0);
    expect(model.lede).toContain(`outside the ±${TOLERANCE} FTE tolerance`);
  });

  it('says where the slack is when a clean quarter has some', () => {
    const model = build({
      skills: [skill('a', 'A', 1)],
      gapCells: cells({
        a: [
          [3, 1],
          [3, 3],
          [3, 3],
        ],
      }),
    });
    expect(model.headline).toBe('Q3.26 is covered, with room in one cell.');
    expect(model.shortCells).toBe(0);
  });

  it('refuses to state a gap when nobody is on the roster', () => {
    const model = build({
      rosterCount: 0,
      skills: [skill('a', 'A', 1)],
      gapCells: cells({
        a: [
          [0, 4],
          [0, 4],
          [0, 4],
        ],
      }),
    });
    expect(model.unstaffed).toBe(true);
    expect(model.headline).toBe('Nobody is staffed in Q3.26.');
    expect(model.lede).toContain('not a number until somebody is on the roster');
  });

  it('does not send the reader to the roster for a quarter with nothing in it', () => {
    // FOUND BY PICKING Q4.26 IN THE COMMITTED SEED, which has neither a roster
    // nor demand. "Nobody is staffed in Q4.26" is TRUE there and is the wrong
    // thing to say: it points at the roster to fix a quarter that has nothing
    // to staff against. True-and-misdirecting is the failure a generated
    // headline is most likely to produce, and the only way to see it is to go
    // to the quarter and read it.
    const model = build({
      rosterCount: 0,
      projectCount: 0,
      skills: [skill('a', 'A', 1)],
      gapCells: cells({
        a: [
          [0, 0],
          [0, 0],
          [0, 0],
        ],
      }),
    });
    expect(model.unstaffed).toBe(true);
    expect(model.noDemand).toBe(true);
    expect(model.headline).toBe('Q3.26 has no roster and no demand yet.');
    expect(model.lede).toContain('no gap to state until one of the two exists');
    // And the band note must not render `countWord(0)` into the sentence.
    expect(model.bandNote).not.toContain('no projects ask for');
    expect(model.outsideBand).toBe(0);
  });

  it('says so when there is a roster and nothing to staff against', () => {
    const model = build({
      skills: [skill('a', 'A', 1)],
      gapCells: cells({
        a: [
          [2, 0],
          [2, 0],
          [2, 0],
        ],
      }),
    });
    expect(model.noDemand).toBe(true);
    expect(model.headline).toBe('Nothing is planned for Q3.26 yet.');
  });

  it('calls out a repeated role in the lede, because that is the hire count', () => {
    const model = build({
      skills: [skill('se', 'Senior Engineer', 1), skill('e', 'Engineer', 2)],
      gapCells: cells({
        se: [
          [2, 2],
          [2, 3],
          [2, 4.2],
        ],
        e: [
          [3, 3],
          [3, 4],
          [3, 5.3],
        ],
      }),
    });
    expect(model.repeatSkillCount).toBe(2);
    expect(model.lede).toContain('two roles are short in consecutive months');
    expect(model.lede).toContain('two standing gaps, not four separate ones');
  });

  it('counts repeats across the WHOLE quarter, not into the focus month', () => {
    // THE BUG THIS PINS, found by rendering it. The repeat count used to ask
    // "which of the focus month's shortfalls were also short the month
    // before". When the focus month is the quarter's FIRST month there is
    // nothing in scope to repeat from, so the answer was always zero — and the
    // lede printed "none of them repeats month to month" directly above a rail
    // that said two roles carried four of the five worst cells. Two sentences
    // from the same data, contradicting each other on screen.
    const model = build({
      skills: [skill('a', 'A', 1), skill('b', 'B', 2)],
      gapCells: cells({
        // A is short in July and August; July is the focus month (two short
        // skills to August's one), so the old rule saw no repeat at all.
        a: [
          [1, 3],
          [1, 2.5],
          [1, 1],
        ],
        b: [
          [1, 2.5],
          [1, 1],
          [1, 1],
        ],
      }),
    });
    expect(model.focusMonth?.monthKey).toBe('2026-07');
    expect(model.repeatSkillCount).toBe(1);
    expect(model.lede).toContain('one role is short in consecutive months');
    expect(model.lede).not.toContain('no role is short twice in a row');
  });
});

describe('the model', () => {
  const model = () =>
    build({
      skills: [skill('ok', 'Steady', 1), skill('bad', 'Short', 2), skill('spare', 'Spare', 3)],
      gapCells: cells({
        ok: [
          [1, 1],
          [1, 1],
          [1, 1],
        ],
        bad: [
          [1, 2],
          [1, 3],
          [1, 4],
        ],
        spare: [
          [3, 1],
          [3, 1],
          [3, 1],
        ],
      }),
    });

  it('orders rows worst quarter gap first — the redundant channel for severity', () => {
    expect(model().rows.map((r) => r.skillName)).toEqual(['Short', 'Steady', 'Spare']);
  });

  it('averages FTE over months rather than summing it', () => {
    const short = model().rows[0];
    expect(short.need).toBeCloseTo(3, 6);
    expect(short.have).toBeCloseTo(1, 6);
    expect(short.qGap).toBeCloseTo(-2, 6);
  });

  it('leaves Cover undefined rather than dividing by nothing', () => {
    const m = build({
      skills: [skill('a', 'A', 1)],
      gapCells: cells({
        a: [
          [1, 0],
          [1, 0],
          [1, 0],
        ],
      }),
    });
    expect(m.rows[0].cover).toBeNull();
  });

  it('ranks single months, not quarters, and marks the repeats', () => {
    const { ranking } = model();
    expect(ranking[0]).toMatchObject({ skillName: 'Short', monthKey: '2026-09', gap: -3 });
    expect(ranking.map((r) => r.repeat)).toEqual([true, true, false]);
    expect(ranking[0].share).toBe(1);
  });

  it('counts a cell as outside the band only past the tolerance', () => {
    const m = model();
    expect(m.shortCells).toBe(3);
    expect(m.slackCells).toBe(3);
    expect(m.outsideBand).toBe(6);
    expect(m.cellCount).toBe(9);
  });

  it('shares one sparkline domain across every row, and it always holds the band', () => {
    const m = model();
    expect(m.sparkTop).toBeGreaterThanOrEqual(TOLERANCE);
    expect(m.sparkBottom).toBeLessThanOrEqual(-TOLERANCE);
    expect(m.sparkBottom).toBeCloseTo(-3, 6);
  });

  it('survives a quarter with no skills at all without dividing by zero', () => {
    const m = build({ skills: [], gapCells: [] });
    expect(m.cellCount).toBe(0);
    expect(m.netGap).toBe(0);
    expect(m.coverage).toBeNull();
    expect(m.headline).toBe('Nothing is planned for Q3.26 yet.');
  });
});

describe('prose helpers', () => {
  // `countWord` IS NOT THIS MODULE'S ANY MORE and its own cases moved with it
  // to src/lib/words.test.ts. What is left here is the one property the
  // COCKPIT depends on — that a count renders as a word at the sizes this
  // screen's sentences actually reach — asserted against the shared helper so
  // that a future change to it fails on this screen's terms.
  //
  // THE CASE THAT USED TO LIVE HERE WAS `countWord(11) === '11'`, and it is
  // gone because it was pinning a CAP rather than a behaviour. Four view
  // models had this function; two capped at ten and two at twelve, and the
  // shared one takes twelve. src/lib/words.ts argues that.
  it('spells the counts this screen can reach', () => {
    expect(countWord(0)).toBe('no');
    expect(countWord(3)).toBe('three');
    expect(countWord(10)).toBe('ten');
  });

  it('gives the full month name, where the heatmap gives the abbreviation', () => {
    expect(monthName('2026-09')).toBe('September');
    expect(monthName('2026-01')).toBe('January');
  });
});
