// Every sentence the Capacity view asserts, pinned.
//
// WHY THIS FILE IS LONG. The screen's headline is generated from the data, and
// the Cockpit shipped four generated sentences that were true and wrong: a
// delta against an empty quarter printed the whole of supply as its own
// growth; a count scoped to the wrong window contradicted the rail beside it.
// The lesson written down from that is "generated prose is only safe if every
// clause is a reading", and the only way to hold that is to compute the
// reading twice — once in the model and once here, from the other direction.
//
// IT RUNS AGAINST THE COMMITTED SEED as well as against built fixtures,
// because the branches that bite are the ones real data takes. The seed's
// Q3.26 has twelve people, one skill profile nobody holds, two allocation
// cells missing outright and one person at half time all quarter, and ZERO
// orphan allocations — which is why the orphan branches get fixtures of their
// own rather than a hope.

import { describe, expect, it } from 'vitest';
import type { Allocation, AppState, Resource, ResourceQuarter, SkillProfile } from '@/domain/types';
import { AREAS } from '@/domain/period';
import { indexAllocations, quarterMonths } from '@/engine';
import { orphanAllocations } from '@/engine/capacity';
import { seedState } from '@/state/seed';
import { buildCapacityModel, orphanReport, type CapacityModel } from './capacityModel';

const Q = 'Q3.26';
const MONTHS = quarterMonths(Q);

function rosterOf(state: AppState, quarterKey: string): Resource[] {
  const staffed = new Set(
    state.resourceQuarters.filter((m) => m.quarterKey === quarterKey).map((m) => m.resourceId),
  );
  return state.resources.filter((r) => staffed.has(r.id));
}

function modelOf(state: AppState, quarterKey = Q): CapacityModel {
  const months = quarterMonths(quarterKey);
  return buildCapacityModel({
    quarterKey,
    months,
    roster: rosterOf(state, quarterKey),
    skills: [...state.skillProfiles].sort((a, b) => a.order - b.order),
    areaOrder: AREAS,
    allocIdx: indexAllocations(state.allocations),
    orphans: orphanReport(orphanAllocations(state), state.resources, quarterKey, [
      quarterKey,
      'Q4.26',
    ]),
  });
}

// ---------------------------------------------------------------------------
// A hand-built store, for the branches the seed does not take.
// ---------------------------------------------------------------------------

interface FixtureSpec {
  /** name -> per-week FTE, 12 entries (Jul W1..Sep W4). `null` = no cell at all. */
  people: { name: string; area: string; skill: string; weeks: (number | null)[] }[];
  /** Skill profiles, in display order. Defaults to the skills the people hold. */
  skills?: string[];
  /** Allocation cells with no membership row, as [name, weekKey, fte]. */
  orphanCells?: [string, string, number][];
}

function fixture(spec: FixtureSpec): AppState {
  const base = seedState();
  const skillNames = spec.skills ?? [...new Set(spec.people.map((p) => p.skill))];
  const skillProfiles: SkillProfile[] = skillNames.map((name, i) => ({
    id: `sk-${i}`,
    name,
    premiumFlex: false,
    order: i,
  }));

  const weeks = MONTHS.flatMap((m) => [1, 2, 3, 4].map((i) => `${m}-W${i}`));
  const resources: Resource[] = [];
  const allocations: Allocation[] = [];
  const resourceQuarters: ResourceQuarter[] = [];

  spec.people.forEach((p, pi) => {
    const id = `r-${pi}`;
    resources.push({
      id,
      name: p.name,
      area: p.area,
      skillProfileId: `sk-${skillNames.indexOf(p.skill)}`,
      order: pi,
    });
    resourceQuarters.push({ resourceId: id, quarterKey: Q });
    p.weeks.forEach((fte, wi) => {
      if (fte == null) return;
      allocations.push({ resourceId: id, weekKey: weeks[wi], fte });
    });
  });

  for (const [name, weekKey, fte] of spec.orphanCells ?? []) {
    const existing = resources.find((r) => r.name === name);
    allocations.push({ resourceId: existing?.id ?? `ghost-${name}`, weekKey, fte });
  }

  return { ...base, resources, resourceQuarters, allocations, skillProfiles };
}

const full = (): number[] => Array<number>(12).fill(1);

// ---------------------------------------------------------------------------
// The seed: the arithmetic the sentences are about
// ---------------------------------------------------------------------------

describe('the committed seed, Q3.26', () => {
  const model = modelOf(seedState());

  it('reads the roster the quarter actually holds', () => {
    expect(model.headcount).toBe(12);
    expect(model.skillCount).toBe(9);
    expect(model.cellCount).toBe(144);
    expect(model.areas.map((a) => a.area)).toEqual(['Platform', 'Delivery']);
    expect(model.areas.map((a) => a.people.length)).toEqual([3, 9]);
  });

  it('foots: the areas sum to the quarter, the months average to it', () => {
    const areaSum = model.areas.reduce((s, a) => s + a.qAvg, 0);
    expect(areaSum).toBeCloseTo(model.qAvg, 10);
    const monthMean = model.totals.reduce((s, t) => s + t.fte, 0) / model.totals.length;
    expect(monthMean).toBeCloseTo(model.qAvg, 10);
    expect(model.totals.map((t) => t.fte)).toEqual([11, 11.5, 11.5]);
    expect(model.qAvg).toBeCloseTo(11.3333, 4);
  });

  it('foots: each area week total is the sum of its own people', () => {
    for (const area of model.areas) {
      area.weekTotals.forEach((total, i) => {
        expect(total).toBeCloseTo(
          area.people.reduce((s, p) => s + p.weeks[i].fte, 0),
          10,
        );
      });
    }
  });

  // THE LEDE'S ARITHMETIC. "...which costs 0.67 FTE a month" is the FTE-months
  // people are short, over the months, and it is the whole of the difference
  // between twelve people and 11.33 FTE only while nobody is booked above one.
  it('the FTE-months people are short ARE the headcount-to-supply difference', () => {
    const people = model.areas.flatMap((a) => a.people);
    const short = people.reduce((s, p) => s + p.shortBy, 0);
    const over = people.reduce((s, p) => s + p.overBy, 0);
    expect(over).toBe(0);
    expect(short).toBeCloseTo(model.underFull * model.months.length, 10);
    expect(short).toBeCloseTo(2, 10);
  });

  it('names July as the thin month, which is not the mockup’s August', () => {
    // The mockup's whole band is "August is two people being away"; against
    // the committed seed August is one of the two FULL months and July is the
    // thin one, because the two missing cells are both W1 of July.
    expect(model.thinnest?.label).toBe('Jul 26');
    expect(model.fullest?.fte).toBe(11.5);
    expect(model.flat).toBe(false);
    expect(model.thinnest?.underFull).toBeCloseTo(1, 10);
  });

  it('finds the one skill profile nobody on the roster holds', () => {
    expect(model.unstaffedSkills.map((s) => s.skillName)).toEqual(['Demand Analyst']);
    const nil = model.skills.find((s) => s.skillName === 'Demand Analyst')!;
    expect(nil.people).toBe(0);
    // No week for it to be short of — the em dash, and the reason it is one.
    expect(nil.weeksShort).toBeNull();
  });

  it('nobody is booked above a full week, so no caution is owed', () => {
    expect(model.overFullCells).toEqual([]);
  });
});

describe('the seed’s sentences', () => {
  const model = modelOf(seedState());

  it('the headline leads on the empty skill, and names it', () => {
    expect(model.headline).toBe('Nobody on the Q3.26 roster holds Demand Analyst.');
  });

  it('the lede states the counts it leads with, and they add up', () => {
    expect(model.lede).toContain('Eight of the nine skill profiles have somebody against them');
    expect(model.lede).toContain('Demand Analyst has nobody');
    expect(model.lede).toContain('The twelve who are here average 11.33 FTE a month');
    expect(model.lede).toContain('thinnest in July at 11');
    // THE CLAUSE THE MOCKUP HAS AND THIS DOES NOT. Its lede prices the missing
    // skill at "0.3 FTE of demand"; against the committed seed Demand Analyst
    // has ZERO demand in Q3.26 and every skill's gap is 0.00, so that clause
    // would have been the Cockpit's "true and misdirecting" failure, here.
    // Case-sensitive: "Demand Analyst" is a profile NAME, not a claim about
    // what the portfolio asks for.
    expect(model.lede).not.toMatch(/\bdemand(s|ed|ing)?\b/);
  });

  it('the rail heading is a comparison the table beside it can be checked against', () => {
    expect(model.railClaim).toBe('July is 0.5 FTE thinner than the rest of the quarter.');
  });

  it('the rail note names the people the thin month is made of', () => {
    expect(model.railNote).toContain('July is twelve minus 11');
    expect(model.railNote).toContain('that whole 1 FTE is three people');
    expect(model.railNote).toContain('Karin Oyelaran at 0.5');
    expect(model.railNote).toContain('Ada Whitfield at 0.75');
    expect(model.railNote).toContain('Farid Lindqvist at 0.75');
    expect(model.railNote).toContain('The three months average to 11.33 FTE');
  });

  // THE NOTE USED TO SAY "EVERY MONTH COLUMN FOOTS TO TOTAL SUPPLY", which was
  // about a table with a column per month. The rail's table has one trend, so
  // the sentence is gone and must not come back describing columns that are not
  // on the page.
  it('the rail note does not describe month columns the rail does not have', () => {
    expect(model.railNote).not.toMatch(/column/);
  });

  it('the trend scales are zero-based and cover every point they draw', () => {
    const perSkill = Math.max(...model.skills.flatMap((r) => r.months.map((m) => m.fte)));
    expect(model.sparkTop.skills).toBeCloseTo(perSkill, 10);
    expect(model.sparkTop.total).toBeCloseTo(Math.max(...model.totals.map((t) => t.fte)), 10);
    expect(model.sparkTop.total).toBeGreaterThan(model.sparkTop.skills);
  });

  it('the eyebrow counts months, not ISO weeks, because the data has no W27', () => {
    expect(model.eyebrow).toBe('Q3 2026 · Jul to Sep · 12 people · 144 editable cells');
    expect(model.eyebrow).not.toMatch(/W\d\d/);
  });

  it('the standing note reports the orphan check passing, because it did', () => {
    expect(orphanAllocations(seedState())).toEqual([]);
    expect(model.orphans).toBeNull();
    expect(model.pageNote).toContain('144 cells you can type in');
    expect(model.pageNote).toContain('belongs to a roster row');
    expect(model.pageNote).not.toMatch(/banner/);
  });
});

// ---------------------------------------------------------------------------
// The branches the seed does not take
// ---------------------------------------------------------------------------

describe('a quarter with no roster', () => {
  const model = modelOf(seedState(), 'Q4.26');

  it('says nobody is on it and claims nothing else', () => {
    expect(model.empty).toBe(true);
    expect(model.headcount).toBe(0);
    expect(model.headline).toBe('Nobody is staffed in Q4.26.');
    expect(model.lede).toContain('an absence rather than a zero');
  });

  // A SUPERLATIVE OVER A SET OF ZEROES IS NOT A FINDING. The Cockpit printed
  // "October alone / 0 FTE / The quarter's worst month" on an empty quarter
  // before this branch existed there.
  it('does not name a thinnest month over three zeroes', () => {
    expect(model.railClaim).toBe('There is no roster to read yet.');
    expect(model.railClaim).not.toMatch(/thin/i);
  });

  it('still lists every skill profile, at zero', () => {
    expect(model.skills).toHaveLength(9);
    expect(model.skills.every((s) => s.unstaffed)).toBe(true);
    expect(model.unstaffedSkills).toHaveLength(9);
  });
});

describe('a whole roster', () => {
  const model = modelOf(
    fixture({
      people: [
        { name: 'Ann', area: 'Platform', skill: 'Engineer', weeks: full() },
        { name: 'Bo', area: 'Platform', skill: 'Engineer', weeks: full() },
      ],
    }),
  );

  it('still makes a claim rather than falling back to a label', () => {
    expect(model.headline).toBe('Two people, two FTE, every month of Q3.26.');
    expect(model.flat).toBe(true);
    expect(model.underFull).toBeCloseTo(0, 10);
  });

  it('the rail note says nobody runs under full time', () => {
    expect(model.railNote).toContain('No month differs from another');
    expect(model.railNote).toContain('no week cell is under a full FTE');
  });

  it('the rail claim does not invent a thin month out of three equal ones', () => {
    expect(model.railClaim).toBe('Every month of Q3.26 holds the same 2 FTE.');
  });
});

describe('a person booked above a full week', () => {
  // Ann is 1.4 in Aug W2 and Bo is 0.5 for the whole of August, so AUGUST is
  // both the thinnest month and the month holding the over-full cell — which
  // is the arrangement that makes the rail note's identity false. (The first
  // draft of this fixture put the two in different months and the model was
  // RIGHT to keep "that whole" in the thin one: the note's identity is
  // per-month and only breaks in a month that holds an over-full cell.)
  // `setAllocation` clamps at zero and NOT at one, so the store saves 1.4 and
  // every average counts it — which is what the copy has to say.
  const annWeeks = full();
  annWeeks[5] = 1.4;
  const boWeeks = full();
  for (let i = 4; i < 8; i++) boWeeks[i] = 0.5;
  const model = modelOf(
    fixture({
      people: [
        { name: 'Ann', area: 'Platform', skill: 'Engineer', weeks: annWeeks },
        { name: 'Bo', area: 'Platform', skill: 'Engineer', weeks: boWeeks },
      ],
    }),
  );

  it('finds the cell', () => {
    expect(model.overFullCells).toHaveLength(1);
    expect(model.overFullCells[0].person.name).toBe('Ann');
    expect(model.overFullCells[0].cell.label).toBe('W2');
  });

  // THE IDENTITY HAS A SECOND TERM AND THE SENTENCE HAS TO KNOW IT. Σ(short)
  // is no longer the headcount-to-supply difference once somebody is over a
  // full week, so the word "whole" is withheld in both places that use it.
  it('withholds the "whole" claim, which is now false', () => {
    const people = model.areas.flatMap((a) => a.people);
    const short = people.reduce((s, p) => s + p.shortBy, 0);
    const over = people.reduce((s, p) => s + p.overBy, 0);
    expect(over).toBeGreaterThan(0);
    expect(short - over).toBeCloseTo(model.underFull * model.months.length, 10);
    expect(short).not.toBeCloseTo(model.underFull * model.months.length, 4);

    expect(model.railNote).not.toContain('that whole');
    expect(model.railNote).toContain('somebody over one');
  });
});

describe('several skills with nobody', () => {
  const model = modelOf(
    fixture({
      people: [{ name: 'Ann', area: 'Platform', skill: 'Engineer', weeks: full() }],
      skills: ['Engineer', 'Test Engineer', 'Demand Analyst'],
    }),
  );

  it('counts them instead of listing one', () => {
    expect(model.headline).toBe('Two of three skills have nobody on the Q3.26 roster.');
    expect(model.lede).toContain('One of the three skill profiles have somebody against them');
  });
});

// `countWord(0)` IS THE WORD "NO", and the Cockpit records exactly this trap:
// a generic clause rendered "Demand is what no projects ask for". "No of the
// nine profiles have somebody" is the same shape of grammatical nonsense.
describe('a roster whose people hold no configured profile at all', () => {
  const state = (() => {
    const base = fixture({
      people: [{ name: 'Ann', area: 'Platform', skill: 'Engineer', weeks: full() }],
      skills: ['Engineer', 'Test Engineer'],
    });
    // Repoint the one person at a profile that is not in the list — a renamed
    // or deleted profile in Data & Settings leaves exactly this shape.
    return {
      ...base,
      resources: base.resources.map((r) => ({ ...r, skillProfileId: 'sk-gone' })),
    };
  })();
  const model = modelOf(state);

  it('does not print "No of the two profiles"', () => {
    expect(model.unstaffedSkills).toHaveLength(2);
    expect(model.headline).toBe('No skill profile has anybody on the Q3.26 roster.');
    expect(model.lede).toContain('Not one of the two skill profiles has somebody against it');
    expect(model.lede).not.toMatch(/\bNo of\b/);
  });
});

// ---------------------------------------------------------------------------
// The orphan report — the capability this whole rebuild owes
// ---------------------------------------------------------------------------

describe('orphanReport', () => {
  const state = fixture({
    people: [{ name: 'Ada Whitfield', area: 'Platform', skill: 'Engineer', weeks: full() }],
    skills: ['Engineer'],
    orphanCells: [
      ['Ada Whitfield', '2026-10-W1', 1],
      ['Ada Whitfield', '2026-10-W2', 1],
      ['Farid Lindqvist', '2026-11-W2', 0.5],
    ],
  });

  const report = orphanReport(orphanAllocations(state), state.resources, Q, [Q, 'Q4.26']);

  it('the engine finds exactly the three planted cells', () => {
    expect(orphanAllocations(state)).toHaveLength(3);
    expect(report).not.toBeNull();
    expect(report!.cells).toHaveLength(3);
    expect(report!.fteWeeks).toBeCloseTo(2.5, 10);
  });

  it('names the cells so a reader can go and look at them', () => {
    expect(report!.title).toBe('Three week cells belong to a roster that does not exist');
    expect(report!.detail).toContain('Ada Whitfield holds 1 FTE in Oct 26 W1 and 1 in Oct 26 W2');
    expect(report!.detail).toContain('2.5 FTE-weeks sit in the file and in no total anywhere');
    expect(report!.cells.map((c) => c.where)).toEqual(['Oct 26 W1', 'Oct 26 W2', 'Nov 26 W2']);
    expect(report!.cells.map((c) => c.quarterKey)).toEqual(['Q4.26', 'Q4.26', 'Q4.26']);
  });

  it('summarises a person with more than three cells as a span, not a list of weeks', () => {
    const many = fixture({
      people: [{ name: 'Ada Whitfield', area: 'Platform', skill: 'Engineer', weeks: full() }],
      skills: ['Engineer'],
      orphanCells: [
        ['Ada Whitfield', '2026-10-W3', 1],
        ['Ada Whitfield', '2026-10-W1', 1],
        ['Ada Whitfield', '2026-10-W2', 1],
        ['Ada Whitfield', '2026-11-W1', 0.5],
      ],
    });
    const r = orphanReport(orphanAllocations(many), many.resources, Q, [Q, 'Q4.26'])!;
    expect(r.detail).toContain(
      'Ada Whitfield holds 3.5 FTE-weeks across four week cells, Oct 26 W1 to Nov 26 W1',
    );
    expect(r.detail).not.toContain('1 in Oct 26 W2');
    // The grid under the prose still lists every cell.
    expect(r.cells).toHaveLength(4);
  });

  // THE RECONCILIATION CLAUSE IS A READING, NOT A TEMPLATE. This is the
  // sentence the mockup's own note hangs on: a warning a reader can check
  // against the grid underneath is one they act on rather than distrust.
  it('says the quarter on screen is correct, when it is', () => {
    expect(report!.inSelected).toBe(0);
    expect(report!.reassurance).toBe(
      'Q3.26 below is unaffected and correct — which is exactly why this is easy to miss, ' +
        'and why it has twice been reported as data loss.',
    );
    expect(report!.jumpTo).toBe('Q4.26');
  });

  it('says the opposite when the quarter on screen IS affected', () => {
    const here = orphanReport(orphanAllocations(state), state.resources, 'Q4.26', [Q, 'Q4.26']);
    expect(here!.inSelected).toBe(3);
    // CAPITALISED, because this clause OPENS a sentence. It did not, and the
    // page said "...and in no total anywhere. three of them fall in Q4.26
    // itself" — found by planting an orphan and looking at the banner, which
    // is the only way that one was ever going to surface.
    expect(here!.reassurance).toMatch(/^Three of them fall in Q4\.26 itself/);
    expect(here!.reassurance).toContain('the grids below are missing them');
    expect(here!.reassurance).not.toContain('unaffected and correct');
    // Nowhere else to send them — they are already looking at it.
    expect(here!.jumpTo).toBeNull();
  });

  it('survives an allocation whose Resource row is gone too', () => {
    const ghostOnly = {
      ...state,
      allocations: state.allocations.filter((a) => a.resourceId.startsWith('ghost-')),
    };
    const r = orphanReport(orphanAllocations(ghostOnly), ghostOnly.resources, Q, [Q]);
    expect(r!.cells[0].name).toBe('A person who is no longer on the engagement');
    expect(r!.title).toBe('One week cell belongs to a roster that does not exist');
  });

  it('is null when the file is clean, so no banner renders at all', () => {
    expect(orphanReport([], state.resources, Q, [Q])).toBeNull();
  });

  it('only offers a jump to a quarter the switcher can reach', () => {
    const r = orphanReport(orphanAllocations(state), state.resources, Q, [Q]);
    expect(r!.jumpTo).toBeNull();
  });
});

describe('the model carries the orphan report into the page note', () => {
  const state = fixture({
    people: [{ name: 'Ada', area: 'Platform', skill: 'Engineer', weeks: full() }],
    skills: ['Engineer'],
    orphanCells: [['Ada', '2026-10-W1', 1]],
  });
  const model = modelOf(state);

  it('stops claiming the file is clean the moment it is not', () => {
    expect(model.orphans).not.toBeNull();
    expect(model.pageNote).not.toContain('belongs to a roster row');
    expect(model.pageNote).toContain('the file disagreeing with itself');
  });
});
