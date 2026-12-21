// What this file is for: GENERATED PROSE IS A CORRECTNESS SURFACE.
//
// Five views in a row shipped a sentence that was true of the code and wrong
// on the page. This screen's own instance of that failure shipped and survived
// several rounds of review: a strip reading "Estimate €0 · Actual €618,480 ·
// Variance -€618,480", which is correct arithmetic over two different
// measurement bases and reads as a catastrophic overrun. It is a quarter
// nobody has quoted. No screenshot, type check or contrast gate can see that.
//
// So every sentence is pinned WHOLE and not by substring — a substring pin is
// how "€0 ahead of contract" passes — and every branch the seed cannot reach
// has a synthetic fixture, because the seed exercises exactly one shape of
// this view and it is the degenerate one.
//
// THE SEED'S SHAPE, STATED ONCE: one quarter (Q3.26), two Work Orders, eight
// live projects, six of them on a WO for that quarter, and
// `clientEstimate === null` on every single one. src/engine/oracle.test.ts
// pins the inputs; this pins what the view says about them.

import { describe, expect, it } from 'vitest';
import type { AppState, MonthKey, Project } from '@/domain/types';
import { seedState } from '@/state/seed';
import { computeCost } from '@/engine/cost';
import { quarterMonths } from '@/engine/time';
import { skillMonthRollup } from '@/engine/gap';
import { buildDemandModel, unsignedNote, type DemandModelInput } from './demandModel';

const seed: AppState = seedState();
const seedCost = computeCost(seed);
const Q = 'Q3.26';
const months = quarterMonths(Q) as MonthKey[];
const skills = [...seed.skillProfiles].sort((a, b) => a.order - b.order);
const live = seed.projects.filter((p) => !p.archived);

function build(over: Partial<DemandModelInput> = {}) {
  return buildDemandModel({
    quarterKey: Q,
    months,
    liveProjects: live,
    visibleProjects: live,
    cost: seedCost,
    demandCells: skillMonthRollup(seed, months).demand,
    skills,
    searching: false,
    filtered: false,
    elsewhereJump: null,
    ...over,
  });
}

const model = build();

/** Two decimal places, so a float tail cannot fail an equality. */
const money = (n: number): number => Math.round(n * 100) / 100;

describe('demandModel — the seed, figure by figure', () => {
  it('pins the scope', () => {
    expect({
      quarterKey: model.quarterKey,
      months: model.months,
      inView: model.inView,
      liveCount: model.liveCount,
      priced: model.priced,
      workOrders: model.workOrders,
    }).toEqual({
      quarterKey: 'Q3.26',
      months: ['2026-07', '2026-08', '2026-09'],
      inView: 8,
      liveCount: 8,
      // THE WHOLE OF THE SEED'S SHAPE IN ONE FIGURE. Not one project carries a
      // client estimate, which is why every sentence below has a branch for it.
      priced: 0,
      workOrders: 2,
    });
  });

  it('reproduces the engine split, which is the claim the band foots on', () => {
    // THE RECONCILIATION THAT LICENSES THE WHOLE COST BASIS. This model
    // buckets `projectCostByQuarter` by `woFor(project, quarter)`; the engine
    // routes each CELL on `project.woByQuarter[quarter]` in `attribute()`.
    // Those have to be the same partition or the band's identity is a
    // coincidence. On the seed, which spans one quarter, the two can be
    // compared directly against `contractedValue` / `pipelineValue`.
    expect(money(model.onWorkOrder)).toBe(money(seedCost.contractedValue));
    expect(money(model.unsigned)).toBe(money(seedCost.pipelineValue));
    expect(money(model.costTotal)).toBe(money(model.onWorkOrder + model.unsigned));
  });

  it('pins both bases and the variance', () => {
    expect({
      estimate: money(model.estimate),
      costTotal: money(model.costTotal),
      onWorkOrder: money(model.onWorkOrder),
      unsigned: money(model.unsigned),
      variance: money(model.variance),
      coveredPct: Math.round(model.coveredShare * 100),
    }).toEqual({
      estimate: 0,
      costTotal: 618480,
      onWorkOrder: 523480,
      unsigned: 95000,
      variance: -618480,
      coveredPct: 85,
    });
  });

  it('ranks what is unsigned, worst first, and shares sum to one', () => {
    expect(model.unsignedProjects.map((p) => [p.name, money(p.amount)])).toEqual([
      ['Fathom Analytics', 54450],
      ['Girder Refresh', 40550],
    ]);
    expect(money(model.unsignedProjects.reduce((s, p) => s + p.share, 0))).toBe(1);
  });
});

describe('demandModel — every sentence, whole', () => {
  it('pins the hero', () => {
    expect(model.eyebrow).toBe('8 projects · 2 work orders');
    expect(model.headline).toBe('No project in Q3.26 carries a client estimate');
    expect(model.lede).toBe(
      'Eight projects in Q3.26 cost €618,480 to run — €523,480 of it on a Work Order, ' +
        '€95,000 on none. Not one of them carries a client estimate yet, so the variance ' +
        'below is the cost restated rather than an overrun. These estimates ask 15.32 FTE ' +
        'a month of the team.',
    );
    expect(model.ctaLabel).toBe('Open the contract');
    expect(unsignedNote(model)).toBe('2 projects · Fathom Analytics and Girder Refresh');
  });

  it('pins the band, including the identity it foots on', () => {
    expect(model.splitClaim).toBe('Nothing is quoted against €618,480 of work');
    expect(model.splitCap).toBe(
      '€523,480 on a Work Order + €95,000 on none = €618,480 of cost. €0 of estimate − ' +
        '€618,480 of cost = -€618,480. No project on the page is quoted, so the estimate ' +
        'column counts nothing and the cost column counts all of them.',
    );
  });

  it('pins the list note and the rail', () => {
    expect(model.listNote).toBe(
      'All 8 projects in the plan have effort here. Scoped to Q3.26 (Jul 26 to Sep 26), the ' +
        'quarter chosen at the top of the page. Search reaches every quarter and offers the jump ' +
        'when a match lives outside this one.',
    );
    // Five of nine skills, and 88% of the 15.32 FTE — the two figures the
    // claim rests on, both computed from the ranking it sits above.
    expect(model.railTitle).toBe('Five skills carry 88% of the demand');
    expect(model.railNote).toBe('8 of 9 skill profiles carry demand this quarter; 1 carries none.');
    expect(model.railCta).toBe('Compare it with the team');
  });

  it('counts the rows the heatmap DRAWS, not the rows that carry a figure', () => {
    // The first version of this note said "8 skills across 3 months" over a
    // nine-row grid, because it counted the skills with demand. True of the
    // data, wrong about the instrument directly under it, and invisible in a
    // screenshot. The table renders every skill profile.
    expect(model.heatNote).toBe(
      '9 skills across 3 months, summed from every project with effort in Q3.26. ' +
        '1 of them carries no demand at all this quarter.',
    );
    expect(model.heatTableName).toBe('Demand in FTE, by skill and month, Q3.26');
  });

  it('does not name a month when two cells tie for busiest', () => {
    // MEASURED ON THE SEED: Platform Engineer is 4.3 FTE in BOTH Jul and Sep.
    // "the busiest cell is Platform Engineer in Jul 26" sends a reader looking
    // for one dark cell and shows them two — true of the iteration order,
    // wrong about the grid.
    expect(model.hottest).toEqual({
      skillName: 'Platform Engineer',
      monthKey: '2026-07',
      fte: 4.3,
      unique: false,
      // ONE skill over two months, which is the tie that still lets the
      // caption name the skill and drop only the month.
      sameSkill: true,
      skillCount: 1,
    });
    expect(model.heatCap).toContain(
      'The ramp is relative to the busiest cell in Q3.26 — Platform Engineer, at 4.3 FTE in ' +
        'more than one month — so a colour here is not comparable with the same colour in ' +
        'another quarter.',
    );

    // And it DOES name one when the month is the answer: drop Sep to 1 and the
    // tie is gone.
    const cells = skillMonthRollup(seed, months).demand.map((c) =>
      c.monthKey === '2026-09' ? { ...c, fte: Math.min(c.fte, 1) } : c,
    );
    expect(build({ demandCells: cells }).heatCap).toContain(
      '— Platform Engineer in Jul 26, at 4.3 FTE —',
    );

    // AND A TIE ACROSS TWO SKILLS IS A THIRD SENTENCE, because naming either
    // one of them is false about that one and silent about the other. The
    // caption keeps the figure, which is the part that is true of both.
    const across = build({
      demandCells: [
        { skillProfileId: skills[0].id, monthKey: months[0], fte: 4.3 },
        { skillProfileId: skills[1].id, monthKey: months[2], fte: 4.3 },
      ],
    });
    expect(across.hottest).toMatchObject({ unique: false, sameSkill: false, skillCount: 2 });
    expect(across.heatCap).toContain('busiest cell in Q3.26 — 4.3 FTE, which two skills reach —');
  });
});

// ---------------------------------------------------------------------------
// The branches the seed cannot reach.
//
// Every one of these is a sentence a user WILL see — the seed is the only
// dataset in the repo and it is the degenerate one, so without these the five
// interesting headlines on this screen are untested prose.
// ---------------------------------------------------------------------------

/** The seed with `clientEstimate` set on every live project. */
function priced(amount: number): Project[] {
  return live.map((p) => ({ ...p, clientEstimate: amount }));
}

describe('demandModel — the branches the seed cannot reach', () => {
  // THE VERB FOLLOWS THE NUMERATOR, and no fixture in the repo could show
  // it: `clientEstimate` is null on every seed project, so `priced` is 0 and
  // the quoted clause never renders at all. One project with an estimate out
  // of eight read "1 of 8 are quoted" — in the lede and again in the band's
  // caption — until the agreement was keyed to `priced` rather than `inView`.
  it('agrees with the numerator when exactly one project is quoted', () => {
    const one = build({
      visibleProjects: live.map((p, i) => (i === 0 ? { ...p, clientEstimate: 100_000 } : p)),
    });
    expect(one.lede).toContain('1 of 8 is quoted');
    expect(one.splitCap).toContain('1 of 8 is quoted');
  });

  it('says so when nothing is in view, and does not claim a variance', () => {
    const empty = build({ visibleProjects: [] });
    expect(empty.headline).toBe('No project has effort in Q3.26');
    expect(empty.splitClaim).toBe('Nothing lands in Q3.26 to total');
    expect(empty.splitCap).toBe('No project lands in this quarter, so every row above is zero.');
    expect(empty.emptyTitle).toBe('No projects with effort in Q3.26');
    expect(empty.emptyHint).toBe(
      'Switch quarters at the top of the page to see projects staffed in another quarter.',
    );
  });

  it('distinguishes an empty FILTER from an empty quarter', () => {
    const filtered = build({ visibleProjects: [], filtered: true });
    expect(filtered.headline).toBe('Nothing in Q3.26 matches what you asked for');
    expect(filtered.emptyTitle).toBe('No projects match this filter');
    expect(filtered.emptyHint).toBe(
      'Try a different filter, or switch quarters at the top of the page.',
    );
  });

  it('offers the jump rather than a dead end when the match is elsewhere', () => {
    const away = build({
      visibleProjects: [],
      searching: true,
      elsewhereJump: { name: 'Girder Refresh', quarter: 'Q4.26', others: 2 },
    });
    expect(away.emptyTitle).toBe('Nothing matching that search in Q3.26');
    expect(away.emptyHint).toBe(
      'Girder Refresh is estimated in Q4.26, and 2 other projects match outside Q3.26.',
    );
    expect(away.jumpQuarter).toBe('Q4.26');
  });

  it('names the one project doing all the unsigned work', () => {
    // Everything on SOW-B2 except Girder Refresh, which is the mockup's shape
    // and the one that earns the headline the board was approved on.
    const onlyGirder = live.map((p) =>
      p.name === 'Girder Refresh' ? p : { ...p, woByQuarter: { [Q]: 'SOW-B2' } },
    );
    const one = build({ visibleProjects: onlyGirder, liveProjects: onlyGirder });
    expect(one.unsignedProjects.map((p) => p.name)).toEqual(['Girder Refresh']);
    expect(one.headline).toBe('No project in Q3.26 carries a client estimate');
    // …and once they ARE quoted, the unsigned claim is the headline.
    const quoted = build({
      visibleProjects: onlyGirder.map((p) => ({ ...p, clientEstimate: 100000 })),
      liveProjects: onlyGirder,
    });
    expect(quoted.headline).toBe('Girder Refresh is doing all of the unsigned work');
    expect(unsignedNote(quoted)).toBe('1 project · Girder Refresh');
  });

  it('does not colour an empty quarter red, and says so when everything is covered', () => {
    const allOnWo = priced(100000).map((p) => ({ ...p, woByQuarter: { [Q]: 'SOW-B2' } }));
    const covered = build({ visibleProjects: allOnWo, liveProjects: allOnWo });
    expect(money(covered.unsigned)).toBe(0);
    expect(covered.headline).toBe('Every euro of Q3.26 work sits on a Work Order');
    expect(unsignedNote(covered)).toBe('Every project is on a Work Order');
  });

  it('states the variance in the direction it actually runs', () => {
    // 8 x 100,000 = 800,000 of estimate against 618,480 of cost.
    const over = priced(100000);
    const ahead = build({ visibleProjects: over, liveProjects: over });
    expect(money(ahead.estimate)).toBe(800000);
    expect(ahead.splitClaim).toBe('Estimate runs €181,520 ahead of cost');

    const under = priced(10000);
    const behind = build({ visibleProjects: under, liveProjects: under });
    expect(behind.splitClaim).toBe('Cost runs €538,480 ahead of estimate');
  });

  it('does not tint a caption against a cell that does not exist', () => {
    const quiet = build({ demandCells: [] });
    expect(quiet.demandRows).toEqual([]);
    expect(quiet.hottest).toBeNull();
    expect(quiet.railTitle).toBe('Q3.26 asks nothing of the team yet');
    expect(quiet.railNote).toBe('All 9 skill profiles are idle this quarter.');
    expect(quiet.heatCap).toContain('Nothing is priced this quarter, so no cell is tinted.');
    expect(quiet.lede).toContain('Nothing here asks anything of the team yet.');
  });
});
