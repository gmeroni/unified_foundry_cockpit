// contractOfficial — the OFFICIAL (client-facing) contract value. 183 lines that
// had zero test coverage, and it computes the figure quoted to the client.
//
// Fixtures are synthetic (see src/test/fixtures.ts): threshold 10 MD, baseline
// €100/day, legacy flex 50/200, July = 20 business days, October = 10. Per-row
// rateOverride is used wherever a test needs an EXACT Actual split, because the
// Actual is what the prorated client Estimate is weighted by.
//
// The seed reaches none of this: every seeded clientEstimate is null, so the
// oracle (src/engine/oracle.test.ts) pins the all-zero official roll-up only.

import { describe, expect, it } from 'vitest';
import { computeCost } from '@/engine/cost';
import { fxEstimate, fxProject, fxRow, fxSow, fxState, money, moneyRecord } from '@/test/fixtures';
import { deriveOfficialContract } from './contractOfficial';
import type { AppState, Sow } from '@/domain/types';

const SIMPLE = 'sk-simple';

/**
 * Two-quarter base: ONE project contracted to WO07 across Q3.26 + Q4.26, client
 * Estimate €100,000, Actual deliberately split 30 / 70 by a flat rate override
 * (6 MD × €100 in July, 14 MD × €100 in October) — so the prorated Estimate is
 * exactly €30,000 / €70,000 and the phasing arithmetic is checkable by hand.
 */
function twoQuarterState(sows: Sow[], extra: Partial<AppState> = {}): AppState {
  return fxState({
    estimateMonths: ['2026-07', '2026-10'],
    projects: [
      fxProject('p1', {
        order: 0,
        estimateMonths: ['2026-07', '2026-10'],
        woByQuarter: { 'Q3.26': 'WO07', 'Q4.26': 'WO07' },
        clientEstimate: 100_000,
      }),
    ],
    estimateRows: [fxRow('r1', 'p1', SIMPLE, { rateOverride: 100 })],
    estimates: [fxEstimate('r1', '2026-07', 0.3), fxEstimate('r1', '2026-10', 1.4)],
    sows,
    ...extra,
  });
}

/** A descoped project whose €30,000 Estimate is credited against `creditWo`. */
const creditor = (creditWo: string) => ({
  projects: [
    fxProject('p1', {
      order: 0,
      estimateMonths: ['2026-07', '2026-10'],
      woByQuarter: { 'Q3.26': 'WO07', 'Q4.26': 'WO07' },
      clientEstimate: 100_000,
    }),
    fxProject('p2', { order: 1, descoped: true, clientEstimate: 30_000, creditWo }),
  ],
  estimateRows: [fxRow('r1', 'p1', SIMPLE, { rateOverride: 100 }), fxRow('r2', 'p2', SIMPLE)],
  estimates: [
    fxEstimate('r1', '2026-07', 0.3),
    fxEstimate('r1', '2026-10', 1.4),
    fxEstimate('r2', '2026-07', 1),
  ],
});

function official(state: AppState) {
  return deriveOfficialContract(state, computeCost(state));
}

describe('deriveOfficialContract — a WO value is the client ESTIMATE, not the Actual', () => {
  const state = twoQuarterState([fxSow('WO07')]);
  const out = official(state);

  it('estimateComputed is Σ prorated client Estimate of the WO’s contracted quarters', () => {
    // Actual is only €2,000 (20 MD of flat-rate work); the official value is the
    // client's €100,000. Confusing the two is the single most expensive mistake
    // this module can make, so it is pinned first.
    expect(money(computeCost(state).sowComputed.get('WO07')!)).toBe(2000);
    expect(money(out.sows[0].estimateComputed)).toBe(100_000);
    expect(moneyRecord(out.sows[0].estByQuarter)).toEqual({
      'Q3.26': 30_000, // 600 / 2,000 of Actual
      'Q4.26': 70_000, // 1,400 / 2,000 of Actual
    });
  });

  it('quarterKeys come from the GLOBAL horizon, and projectCount counts projects', () => {
    expect(out.quarterKeys).toEqual(['Q3.26', 'Q4.26']);
    expect(out.sows[0].projectCount).toBe(1);
  });

  it('sows are returned in Sow.order regardless of array order', () => {
    const shuffled = twoQuarterState([fxSow('WO09', 2), fxSow('WO07', 0), fxSow('WO08', 1)]);
    expect(official(shuffled).sows.map((s) => s.code)).toEqual(['WO07', 'WO08', 'WO09']);
  });
});

describe('deriveOfficialContract — effective = override ?? (estimateComputed − credit)', () => {
  it('no override, no credit => effective = estimateComputed', () => {
    const out = official(twoQuarterState([fxSow('WO07')]));
    expect(out.sows[0].override).toBeNull();
    expect(money(out.sows[0].credit)).toBe(0);
    expect(money(out.sows[0].effective)).toBe(100_000);
    expect(money(out.contractedTotal)).toBe(100_000);
  });

  it('no override, credit €30k => effective = estimateComputed − credit', () => {
    const out = official(twoQuarterState([fxSow('WO07')], creditor('WO07')));
    expect(money(out.sows[0].estimateComputed)).toBe(100_000);
    expect(money(out.sows[0].credit)).toBe(30_000);
    expect(out.sows[0].override).toBeNull();
    expect(money(out.sows[0].effective)).toBe(70_000);
  });

  it('an override WINS and the credit is deliberately IGNORED', () => {
    // ***  INTENTIONAL, USER-CONFIRMED DIVERGENCE FROM THE ENGINE.  ***
    // A credit against an overridden WO must NOT lower the client contract value:
    //   contract view : override ?? (estimateComputed − credit)  => 250,000
    //   cost engine   : (override ?? computed) − credit          => 220,000
    // Both are pinned below. Do not "fix" either one; changing this changes the
    // number quoted to the client.
    const state = twoQuarterState([fxSow('WO07', 0, { overrideValue: 250_000 })], creditor('WO07'));
    const out = official(state);
    const engine = computeCost(state);

    expect(money(out.sows[0].credit)).toBe(30_000);
    expect(out.sows[0].override).toBe(250_000);
    expect(money(out.sows[0].effective)).toBe(250_000); // credit NOT subtracted
    expect(money(out.contractedTotal)).toBe(250_000);

    const wo = engine.sowEffective.find((s) => s.code === 'WO07')!;
    expect(money(wo.effective)).toBe(220_000); // credit IS subtracted
    expect(money(engine.contractedValue)).toBe(220_000);

    // The two figures differ by exactly the credit, plus the Actual/Estimate gap.
    expect(money(out.contractedTotal - wo.effective)).toBe(30_000);
  });

  it('override 0 is an override, not a fallback (?? not ||)', () => {
    const state = twoQuarterState([fxSow('WO07', 0, { overrideValue: 0 })], creditor('WO07'));
    const out = official(state);
    expect(out.sows[0].override).toBe(0);
    expect(money(out.sows[0].effective)).toBe(0);
    expect(money(out.contractedTotal)).toBe(0);
    // Everything still phases (the estimate share exists), just at zero.
    expect(moneyRecord(out.contractedByQuarter)).toEqual({ 'Q3.26': 0, 'Q4.26': 0 });
    expect(money(out.contractedUnphased)).toBe(0);
  });

  it('a credit against an UNKNOWN WO never reaches the official roll-up', () => {
    const out = official(twoQuarterState([fxSow('WO07')], creditor('WOZZ')));
    expect(money(out.sows[0].credit)).toBe(0);
    expect(money(out.sows[0].effective)).toBe(100_000);
    // It became a pipeline reduction instead (engine behaviour, passed through).
    expect(money(out.descopedTotal)).toBe(30_000);
  });
});

describe('deriveOfficialContract — per-quarter phasing by estimate share', () => {
  it('phases the EFFECTIVE value by each quarter’s share of the WO’s estimate', () => {
    // Estimate share 30 / 70; override €200,000 => €60,000 / €140,000.
    const out = official(twoQuarterState([fxSow('WO07', 0, { overrideValue: 200_000 })]));
    expect(moneyRecord(out.contractedByQuarter)).toEqual({
      'Q3.26': 60_000,
      'Q4.26': 140_000,
    });
    expect(money(out.contractedTotal)).toBe(200_000);
    expect(money(out.contractedUnphased)).toBe(0);
  });

  it('phases the credit-reduced effective, not the gross estimate', () => {
    // effective 70,000, share 30 / 70 => 21,000 / 49,000.
    const out = official(twoQuarterState([fxSow('WO07')], creditor('WO07')));
    expect(moneyRecord(out.contractedByQuarter)).toEqual({
      'Q3.26': 21_000,
      'Q4.26': 49_000,
    });
    expect(money(out.contractedTotal)).toBe(70_000);
    expect(money(out.contractedUnphased)).toBe(0);
  });

  it('phasing always sums back to the effective total (no rounding leak)', () => {
    // A 1/3 : 2/3 share — the case where naive per-quarter rounding would drift.
    const state = fxState({
      estimateMonths: ['2026-07', '2026-10'],
      projects: [
        fxProject('p1', {
          estimateMonths: ['2026-07', '2026-10'],
          woByQuarter: { 'Q3.26': 'WO07', 'Q4.26': 'WO07' },
          clientEstimate: 100_000,
        }),
      ],
      estimateRows: [fxRow('r1', 'p1', SIMPLE, { rateOverride: 100 })],
      // 10 MD July (1,000) vs 5 MD October (500) => 2 : 1.
      estimates: [fxEstimate('r1', '2026-07', 0.5), fxEstimate('r1', '2026-10', 0.5)],
      sows: [fxSow('WO07')],
    });
    const out = official(state);
    let phased = 0;
    out.contractedByQuarter.forEach((v) => (phased += v));
    expect(money(phased)).toBe(money(out.contractedTotal));
    expect(money(out.contractedByQuarter.get('Q3.26')!)).toBe(66666.666667);
    expect(money(out.contractedByQuarter.get('Q4.26')!)).toBe(33333.333333);
    expect(money(out.contractedUnphased)).toBe(0);
  });
});

describe('deriveOfficialContract — contractedUnphased = contractedTotal − Σ phased', () => {
  // Three WOs: WO07 has an estimate home (phases), WO08 has no contracted
  // project-quarter at all (a lump-sum / off-horizon WO), WO09 IS contracted but
  // to a project with a NULL clientEstimate, so its estimate share is zero.
  // Neither WO08 nor WO09 can be placed in a visible quarter.
  const state = twoQuarterState(
    [
      fxSow('WO07', 0),
      fxSow('WO08', 1, { overrideValue: 45_000 }),
      fxSow('WO09', 2, { overrideValue: 10_000 }),
    ],
    {
      projects: [
        fxProject('p1', {
          order: 0,
          estimateMonths: ['2026-07', '2026-10'],
          woByQuarter: { 'Q3.26': 'WO07', 'Q4.26': 'WO07' },
          clientEstimate: 100_000,
        }),
        fxProject('p3', {
          order: 1,
          estimateMonths: ['2026-07'],
          woByQuarter: { 'Q3.26': 'WO09' },
          clientEstimate: null,
        }),
      ],
      estimateRows: [fxRow('r1', 'p1', SIMPLE, { rateOverride: 100 }), fxRow('r3', 'p3', SIMPLE)],
      estimates: [
        fxEstimate('r1', '2026-07', 0.3),
        fxEstimate('r1', '2026-10', 1.4),
        fxEstimate('r3', '2026-07', 1),
      ],
    },
  );
  const out = official(state);

  it('a WO with ZERO estimate share is excluded from the quarter phasing', () => {
    expect(moneyRecord(out.sows[1].estByQuarter)).toEqual({}); // WO08: no quarter at all
    expect(moneyRecord(out.sows[2].estByQuarter)).toEqual({ 'Q3.26': 0 }); // WO09: quarter, €0
    expect(moneyRecord(out.contractedByQuarter)).toEqual({
      'Q3.26': 30_000,
      'Q4.26': 70_000,
    });
  });

  it('their effective value surfaces as contractedUnphased', () => {
    expect(money(out.contractedTotal)).toBe(155_000); // 100,000 + 45,000 + 10,000
    expect(money(out.contractedUnphased)).toBe(55_000); // 155,000 − 100,000 phased
  });

  it('projectCount is per WO, and a WO with no projects reports 0', () => {
    expect(out.sows.map((s) => [s.code, s.projectCount])).toEqual([
      ['WO07', 1],
      ['WO08', 0],
      ['WO09', 1],
    ]);
  });

  it('an Actual-only WO (null estimate everywhere) leaves total AND phased at 0', () => {
    // The seed's exact shape, isolated: real billed work, no client Estimate, no
    // override => the official roll-up is all zeros and nothing is "unphased".
    const seedShaped = fxState({
      projects: [fxProject('p1', { woByQuarter: { 'Q3.26': 'WO07' }, clientEstimate: null })],
      estimateRows: [fxRow('r1', 'p1', SIMPLE)],
      estimates: [fxEstimate('r1', '2026-07', 1)],
      sows: [fxSow('WO07')],
    });
    const o = official(seedShaped);
    expect(money(computeCost(seedShaped).sowComputed.get('WO07')!)).toBe(1000);
    expect(money(o.contractedTotal)).toBe(0);
    expect(money(o.contractedUnphased)).toBe(0);
    expect(moneyRecord(o.contractedByQuarter)).toEqual({});
  });
});

describe('deriveOfficialContract — pipeline (no-WO quarters)', () => {
  it('a NEW project (Estimate set, Actual still 0) splits EVENLY across its quarters', () => {
    // The even-split fallback in estimateSplit.ts — the path every freshly created
    // pipeline project takes before any estimate row is priced.
    const state = fxState({
      estimateMonths: ['2026-07', '2026-10'],
      projects: [
        fxProject('p4', {
          estimateMonths: ['2026-07', '2026-10'],
          woByQuarter: {},
          clientEstimate: 90_000,
        }),
      ],
      estimateRows: [],
      estimates: [],
      sows: [fxSow('WO07')],
    });
    const cost = computeCost(state);
    expect(money(cost.projectCost.get('p4')!)).toBe(0); // no priced effort at all
    const out = deriveOfficialContract(state, cost);
    expect(moneyRecord(out.grossPipelineByQuarter)).toEqual({
      'Q3.26': 45_000,
      'Q4.26': 45_000,
    });
    expect(money(out.grossPipelineTotal)).toBe(90_000);
    expect(moneyRecord(out.pipelineEstByProject.get('p4'))).toEqual({
      'Q3.26': 45_000,
      'Q4.26': 45_000,
    });
    expect(moneyRecord(out.netPipelineByQuarter)).toEqual({ 'Q3.26': 45_000, 'Q4.26': 45_000 });
    expect(money(out.netPipelineTotal)).toBe(90_000);
  });

  it('a no-WO quarter with NO estimate and NO actual is skipped entirely', () => {
    // p5 has a null clientEstimate and only works in July: Q3.26 is listed (it has
    // Actual work, at €0 Estimate), Q4.26 is dropped.
    const state = fxState({
      estimateMonths: ['2026-07', '2026-10'],
      projects: [
        fxProject('p5', {
          estimateMonths: ['2026-07', '2026-10'],
          woByQuarter: {},
          clientEstimate: null,
        }),
      ],
      estimateRows: [fxRow('r5', 'p5', SIMPLE)],
      estimates: [fxEstimate('r5', '2026-07', 1)],
    });
    const out = official(state);
    expect(moneyRecord(out.pipelineEstByProject.get('p5'))).toEqual({ 'Q3.26': 0 });
    expect(moneyRecord(out.grossPipelineByQuarter)).toEqual({ 'Q3.26': 0 });
    expect(money(out.grossPipelineTotal)).toBe(0);
  });

  it('a project with neither Estimate nor Actual never appears at all', () => {
    const state = fxState({
      projects: [fxProject('p6', { woByQuarter: {}, clientEstimate: null })],
    });
    const out = official(state);
    expect(out.pipelineEstByProject.size).toBe(0);
    expect(moneyRecord(out.grossPipelineByQuarter)).toEqual({});
  });

  it('descoped projects are excluded, and net = gross − the engine’s descoped spread', () => {
    const state = fxState({
      projects: [
        fxProject('p1', { order: 0, woByQuarter: {}, clientEstimate: 100_000 }),
        fxProject('p2', { order: 1, descoped: true, clientEstimate: 40_000, creditWo: null }),
      ],
      estimateRows: [fxRow('r1', 'p1', SIMPLE, { rateOverride: 100 }), fxRow('r2', 'p2', SIMPLE)],
      estimates: [fxEstimate('r1', '2026-07', 1), fxEstimate('r2', '2026-07', 1)],
    });
    const out = official(state);
    expect(moneyRecord(out.grossPipelineByQuarter)).toEqual({ 'Q3.26': 100_000 });
    // Passed straight through from the engine (already Estimate-based).
    expect(moneyRecord(out.descopedByQuarter)).toEqual({ 'Q3.26': 40_000 });
    expect(money(out.descopedTotal)).toBe(40_000);
    expect(moneyRecord(out.netPipelineByQuarter)).toEqual({ 'Q3.26': 60_000 });
    expect(money(out.netPipelineTotal)).toBe(60_000);
    // The descoped project is not a pipeline line item.
    expect(out.pipelineEstByProject.has('p2')).toBe(false);
  });

  it('net pipeline is keyed on the GLOBAL horizon, so an empty quarter reads 0', () => {
    const state = fxState({
      estimateMonths: ['2026-07', '2026-10'],
      projects: [
        fxProject('p1', { estimateMonths: ['2026-07'], woByQuarter: {}, clientEstimate: 50_000 }),
      ],
      estimateRows: [fxRow('r1', 'p1', SIMPLE, { rateOverride: 100 })],
      estimates: [fxEstimate('r1', '2026-07', 1)],
    });
    const out = official(state);
    expect(moneyRecord(out.grossPipelineByQuarter)).toEqual({ 'Q3.26': 50_000 });
    expect(moneyRecord(out.netPipelineByQuarter)).toEqual({ 'Q3.26': 50_000, 'Q4.26': 0 });
  });
});

// --- Slice 1: memoization ----------------------------------------------------
// deriveOfficialContract is pure over two immutable snapshot-scoped objects, so
// it is cached on BOTH argument identities — keying on `data` alone would be
// wrong, since this function is public and a caller can legitimately pair one
// state with a different cost breakdown.
describe('deriveOfficialContract — memoized on (data, cost) identity', () => {
  it('returns the IDENTICAL roll-up for the same argument pair', () => {
    const state = twoQuarterState([fxSow('WO07')]);
    const cost = computeCost(state);
    const first = deriveOfficialContract(state, cost);
    expect(deriveOfficialContract(state, cost)).toBe(first);
    expect(deriveOfficialContract(state, cost).sows).toBe(first.sows);
  });

  it('recomputes when EITHER argument is a new object', () => {
    const state = twoQuarterState([fxSow('WO07')]);
    const other = twoQuarterState([fxSow('WO07')]);
    const cost = computeCost(state);
    const first = deriveOfficialContract(state, cost);

    // Same state, a hand-built cost slice => must not reuse the cached roll-up.
    const emptyCost = {
      projectCostByQuarter: new Map(),
      sowEffective: [],
      descopedEstimateByQuarter: new Map(),
      descopedEstimateTotal: 0,
    };
    const withEmptyCost = deriveOfficialContract(state, emptyCost);
    expect(withEmptyCost).not.toBe(first);
    // ...and it really did recompute: no Actual to weight by => even split.
    expect(moneyRecord(withEmptyCost.sows[0].estByQuarter)).toEqual({
      'Q3.26': 50_000,
      'Q4.26': 50_000,
    });

    // A different (structurally identical) state also recomputes, and agrees.
    const second = deriveOfficialContract(other, computeCost(other));
    expect(second).not.toBe(first);
    expect(money(second.contractedTotal)).toBe(money(first.contractedTotal));
    expect(moneyRecord(second.contractedByQuarter)).toEqual(moneyRecord(first.contractedByQuarter));
  });
});

describe('archived projects reach no official figure', () => {
  /** One pipeline project (no WO) worth €40,000, and one contracted at €100,000. */
  const both = (archived: { pipeline?: boolean; contracted?: boolean } = {}) =>
    fxState({
      estimateMonths: ['2026-07'],
      projects: [
        fxProject('p1', {
          order: 0,
          estimateMonths: ['2026-07'],
          woByQuarter: { 'Q3.26': 'WO07' },
          clientEstimate: 100_000,
          archived: archived.contracted ?? false,
        }),
        fxProject('p2', {
          order: 1,
          estimateMonths: ['2026-07'],
          woByQuarter: {},
          clientEstimate: 40_000,
          archived: archived.pipeline ?? false,
        }),
      ],
      estimateRows: [
        fxRow('r1', 'p1', SIMPLE, { rateOverride: 100 }),
        fxRow('r2', 'p2', SIMPLE, { rateOverride: 100 }),
      ],
      estimates: [fxEstimate('r1', '2026-07', 1), fxEstimate('r2', '2026-07', 1)],
      sows: [fxSow('WO07')],
    });

  const derive = (state: AppState) => deriveOfficialContract(state, computeCost(state));

  it('leaves both figures alone while nothing is archived', () => {
    const r = derive(both());
    expect(money(r.grossPipelineTotal)).toBe(40_000);
    expect(money(r.contractedTotal)).toBe(100_000);
  });

  it('takes an archived project OUT of gross and net pipeline', () => {
    // The whole ask: a project you are sure will not happen must stop
    // inflating the pipeline figure.
    const r = derive(both({ pipeline: true }));
    expect(money(r.grossPipelineTotal)).toBe(0);
    expect(money(r.netPipelineTotal)).toBe(0);
    expect(r.pipelineEstByProject.has('p2')).toBe(false);
    // ...and does not disturb the contracted side.
    expect(money(r.contractedTotal)).toBe(100_000);
  });

  it('takes an archived project out of its Work Order and its project count', () => {
    const r = derive(both({ contracted: true }));
    expect(money(r.contractedTotal)).toBe(0);
    expect(money(r.sows[0].estimateComputed)).toBe(0);
    expect(r.sows[0].projectCount).toBe(0);
    // The pipeline side is untouched.
    expect(money(r.grossPipelineTotal)).toBe(40_000);
  });

  it('subtracts nothing when an archived project is also descoped', () => {
    // Descoped alone reduces net pipeline by its estimate. Archived must win,
    // or shelving a dead project would read the portfolio LOWER than reality.
    const state = fxState({
      estimateMonths: ['2026-07'],
      projects: [
        fxProject('p1', {
          order: 0,
          estimateMonths: ['2026-07'],
          descoped: true,
          archived: true,
          clientEstimate: 30_000,
        }),
      ],
      estimateRows: [fxRow('r1', 'p1', SIMPLE)],
      estimates: [fxEstimate('r1', '2026-07', 1)],
      sows: [fxSow('WO07')],
    });
    const r = derive(state);
    expect(money(r.descopedTotal)).toBe(0);
    expect(money(r.netPipelineTotal)).toBe(0);
  });
});
