// Engine paths `seedState()` NEVER reaches — measured at runtime, not guessed.
//
// The seed has: 0 descoped projects, 0 non-null fundingSplit, 0 WO overrides,
// 0 non-null rateOverride, 0 post-cutoff projects, 0 non-null clientEstimate.
// So none of the branches below are exercised by the oracle in ./oracle.test.ts.
//
// Overlap note: ./cost.test.ts already covers descoped credit attribution, a WO
// override alone, a rate override alone, and the two rate eras. This file exists
// for the combinations it does NOT: fundingSplit-blindness, and an override and a
// credit landing on the SAME Work Order — the case where the engine's formula
// `(override ?? computed) − credit` visibly differs from the contract view's
// `override ?? (computed − credit)` (see ../views/Contract/contractOfficial.test.ts).

import { describe, expect, it } from 'vitest';
import { RATE_CUTOFF_ISO, usesNewRates } from '@/domain/rates';
import {
  POST_CUTOFF_ISO,
  PRE_CUTOFF_ISO,
  fxEstimate,
  fxProject,
  fxRow,
  fxSow,
  fxState,
  money,
  moneyRecord,
} from '@/test/fixtures';
import { computeCost } from './cost';

const SIMPLE = 'sk-simple';
const PREMIUM = 'sk-premium';

describe('seed gap — fundingSplit is non-null (engine must stay blind to it)', () => {
  // fundingSplit only drives the funding-attribution panels (features/contract/
  // FundingBreakdown, features/demand/FundingSplitBreakdown). No engine number may
  // depend on it. A refactor that starts splitting COST by funding source breaks
  // this test, which is the intent.
  const base = fxState({
    projects: [fxProject('p1', { woByQuarter: { 'Q3.26': 'WO07' } })],
    estimateRows: [fxRow('r1', 'p1', SIMPLE)],
    estimates: [fxEstimate('r1', '2026-07', 1)],
    sows: [fxSow('WO07')],
  });
  const split = fxState({
    ...base,
    projects: [
      fxProject('p1', {
        woByQuarter: { 'Q3.26': 'WO07' },
        fundingSplit: { secondarySource: 'EOS Core', secondaryPct: 35 },
      }),
    ],
  });

  it('produces a byte-identical CostBreakdown with and without a split', () => {
    expect(split.projects[0].fundingSplit).toEqual({
      secondarySource: 'EOS Core',
      secondaryPct: 35,
    });
    expect(computeCost(split)).toEqual(computeCost(base));
  });

  it('still prices the project normally (20 MD > 10 threshold => flex 20 × 50)', () => {
    expect(money(computeCost(split).projectCost.get('p1')!)).toBe(1000);
  });
});

describe('seed gap — a WO carrying BOTH an override and a descoped credit', () => {
  // p1 bills 20 MD flex on WO07 => computed €1,000.
  // p2 is descoped with a €30,000 client Estimate credited against WO07.
  // WO07 also carries a manual override of €250,000.
  const state = fxState({
    projects: [
      fxProject('p1', { order: 0, woByQuarter: { 'Q3.26': 'WO07' } }),
      fxProject('p2', {
        order: 1,
        descoped: true,
        clientEstimate: 30_000,
        creditWo: 'WO07',
        woByQuarter: { 'Q3.26': 'WO07' },
      }),
    ],
    estimateRows: [fxRow('r1', 'p1', SIMPLE), fxRow('r2', 'p2', SIMPLE)],
    estimates: [fxEstimate('r1', '2026-07', 1), fxEstimate('r2', '2026-07', 1)],
    sows: [fxSow('WO07', 0, { overrideValue: 250_000 })],
  });
  const cost = computeCost(state);
  const wo07 = cost.sowEffective.find((s) => s.code === 'WO07')!;

  it('ENGINE formula: effective = (override ?? computed) − credit', () => {
    // LOCKED IN deliberately. The contract view uses a DIFFERENT formula on
    // purpose (a credit must not lower the client-facing contract value); see
    // ../views/Contract/contractOfficial.test.ts. Do not reconcile the two.
    expect(money(wo07.computed)).toBe(1000);
    expect(wo07.override).toBe(250_000);
    expect(money(wo07.credit)).toBe(30_000);
    expect(money(wo07.effective)).toBe(220_000); // 250,000 − 30,000
    expect(money(cost.contractedValue)).toBe(220_000);
  });

  it('the per-QUARTER contracted figure nets the credit off the COMPUTED billing, not the override', () => {
    // Quirk worth pinning: quarters[].contractedValue is built from real billed
    // cost, so an override never reaches it — only the credit does. The quarter
    // therefore reads −29,000 while the WO total reads 220,000.
    expect(moneyRecord(cost.pipelineByQuarter)).toEqual({ 'Q3.26': 0 });
    expect(cost.quarters.map((q) => [q.quarterKey, money(q.contractedValue)])).toEqual([
      ['Q3.26', -29_000],
    ]);
  });

  it('a credited descoped estimate is NOT also a pipeline reduction', () => {
    expect(cost.descopedEstimateTotal).toBe(0);
    expect(moneyRecord(cost.descopedEstimateByQuarter)).toEqual({ 'Q3.26': 0 });
  });
});

describe('seed gap — descoped with creditWo: null vs an existing WO', () => {
  const build = (creditWo: string | null) =>
    computeCost(
      fxState({
        projects: [
          fxProject('p1', { order: 0, woByQuarter: { 'Q3.26': 'WO07' } }),
          fxProject('p2', { order: 1, descoped: true, clientEstimate: 30_000, creditWo }),
        ],
        estimateRows: [fxRow('r1', 'p1', SIMPLE), fxRow('r2', 'p2', SIMPLE)],
        estimates: [fxEstimate('r1', '2026-07', 1), fxEstimate('r2', '2026-07', 1)],
        sows: [fxSow('WO07')],
      }),
    );

  it('creditWo: null => the estimate reduces NET pipeline, no WO is touched', () => {
    const cost = build(null);
    expect(cost.descopedEstimateTotal).toBe(30_000);
    expect(moneyRecord(cost.descopedEstimateByQuarter)).toEqual({ 'Q3.26': 30_000 });
    expect(money(cost.sowEffective[0].credit)).toBe(0);
    expect(money(cost.sowEffective[0].effective)).toBe(1000);
  });

  it('creditWo: an existing WO => the estimate credits that WO, out of pipeline', () => {
    const cost = build('WO07');
    expect(cost.descopedEstimateTotal).toBe(0);
    expect(moneyRecord(cost.descopedEstimateByQuarter)).toEqual({ 'Q3.26': 0 });
    expect(money(cost.sowEffective[0].credit)).toBe(30_000);
    expect(money(cost.sowEffective[0].effective)).toBe(-29_000);
  });

  it('the portfolio total is the same either way — only the attribution moves', () => {
    const nulled = build(null);
    const credited = build('WO07');
    const netNull = nulled.contractedValue + nulled.pipelineValue - nulled.descopedEstimateTotal;
    const netCredit =
      credited.contractedValue + credited.pipelineValue - credited.descopedEstimateTotal;
    expect(money(netNull)).toBe(money(netCredit));
    expect(money(netNull)).toBe(-29_000); // 1,000 billed − 30,000 removed scope
  });

  it('a descoped project with a NULL clientEstimate produces no adjustment at all', () => {
    const cost = computeCost(
      fxState({
        projects: [fxProject('p1', { descoped: true, clientEstimate: null, creditWo: 'WO07' })],
        estimateRows: [fxRow('r1', 'p1', SIMPLE)],
        estimates: [fxEstimate('r1', '2026-07', 1)],
        sows: [fxSow('WO07')],
      }),
    );
    expect(cost.descopedEstimateTotal).toBe(0);
    expect(money(cost.sowEffective[0].credit)).toBe(0);
    expect(money(cost.sowEffective[0].effective)).toBe(0);
    // MD is still tracked for display even though cost is excluded.
    expect(money(cost.projectMD.get('p1')!)).toBe(20);
    expect(cost.projectCost.get('p1')).toBe(0);
  });
});

describe('seed gap — a Sow WITH and WITHOUT overrideValue', () => {
  const build = (sow: ReturnType<typeof fxSow>) =>
    computeCost(
      fxState({
        projects: [fxProject('p1', { woByQuarter: { 'Q3.26': 'WO07' } })],
        estimateRows: [fxRow('r1', 'p1', SIMPLE)],
        estimates: [fxEstimate('r1', '2026-07', 1)],
        sows: [sow],
      }),
    );

  it('no overrideValue key at all => override null, effective = computed', () => {
    const s = build(fxSow('WO07')).sowEffective[0];
    expect(s.override).toBeNull();
    expect(money(s.effective)).toBe(1000);
  });

  it('overrideValue: null is treated the same as absent', () => {
    const s = build(fxSow('WO07', 0, { overrideValue: null })).sowEffective[0];
    expect(s.override).toBeNull();
    expect(money(s.effective)).toBe(1000);
  });

  it('overrideValue set => it replaces the computed value entirely', () => {
    const s = build(fxSow('WO07', 0, { overrideValue: 77_000 })).sowEffective[0];
    expect(money(s.computed)).toBe(1000); // computed is still reported
    expect(s.override).toBe(77_000);
    expect(money(s.effective)).toBe(77_000);
  });

  it('overrideValue: 0 is an override, NOT a fallback to computed (?? vs ||)', () => {
    const s = build(fxSow('WO07', 0, { overrideValue: 0 })).sowEffective[0];
    expect(s.override).toBe(0);
    expect(money(s.effective)).toBe(0);
  });
});

describe('seed gap — an estimateRow with a non-null rateOverride', () => {
  // p1 is override-only (20 MD @ €80 flat). p2 is auto with 6 MD. The override
  // must neither consume nor block p2's baseline budget (threshold 10 MD).
  const cost = computeCost(
    fxState({
      projects: [
        fxProject('p1', { order: 0, woByQuarter: { 'Q3.26': 'WO07' } }),
        fxProject('p2', { order: 1, woByQuarter: { 'Q3.26': 'WO07' } }),
      ],
      estimateRows: [fxRow('r1', 'p1', SIMPLE, { rateOverride: 80 }), fxRow('r2', 'p2', SIMPLE)],
      estimates: [fxEstimate('r1', '2026-07', 1), fxEstimate('r2', '2026-07', 0.3)],
      sows: [fxSow('WO07')],
    }),
  );

  it('bills flat at the override rate, outside the baseline/flex tiers', () => {
    expect(money(cost.projectCost.get('p1')!)).toBe(1600); // 20 × 80
    // An override-only project gets NO tier — it never enters the budget order.
    expect(cost.projectTierByQuarter.get('p1')).toBeUndefined();
  });

  it('override MD is excluded from pooledMD / baselineMD entirely', () => {
    expect(money(cost.quarters[0].pooledMD)).toBe(6); // p2's auto MD only
    expect(money(cost.quarters[0].baselineMD)).toBe(6);
    expect(money(cost.quarters[0].baselineFraction)).toBe(1);
    // 1,600 flat is in neither the baseline nor the flex bucket.
    expect(money(cost.baselineValue)).toBe(600);
    expect(money(cost.flexValue)).toBe(0);
    // ...but it IS in the WO's contracted value.
    expect(money(cost.sowEffective[0].computed)).toBe(2200); // 1,600 + 600
  });

  it('p2 keeps the FULL budget available (the override did not consume it)', () => {
    expect(cost.projectTierByQuarter.get('p2')?.get('Q3.26')).toBe('baseline');
    expect(money(cost.projectCost.get('p2')!)).toBe(600); // 6 × 100
  });
});

describe('seed gap — projects on BOTH rate eras', () => {
  it('usesNewRates is a plain string >= comparison against the cutoff', () => {
    expect(RATE_CUTOFF_ISO).toBe('2026-08-31T00:00:00.000Z');
    expect(usesNewRates({ createdAt: PRE_CUTOFF_ISO })).toBe(false);
    expect(usesNewRates({ createdAt: POST_CUTOFF_ISO })).toBe(true);
    // Exactly ON the cutoff => NEW rates (the comparison is inclusive).
    expect(usesNewRates({ createdAt: RATE_CUTOFF_ISO })).toBe(true);
    // A missing / empty timestamp sorts before the cutoff => legacy (safe default).
    expect(usesNewRates({ createdAt: '' })).toBe(false);
  });

  it('two flex projects created either side of the cutoff bill at different rates', () => {
    // Both are 20 MD premium => over the 10 MD threshold => both flex.
    // Legacy premium flex = 200, new premium flex = 120.
    const cost = computeCost(
      fxState({
        projects: [
          fxProject('old', { order: 0, createdAt: PRE_CUTOFF_ISO }),
          fxProject('new', { order: 1, createdAt: POST_CUTOFF_ISO }),
        ],
        estimateRows: [fxRow('r1', 'old', PREMIUM), fxRow('r2', 'new', PREMIUM)],
        estimates: [fxEstimate('r1', '2026-07', 1), fxEstimate('r2', '2026-07', 1)],
      }),
    );
    expect(cost.projectTierByQuarter.get('old')?.get('Q3.26')).toBe('flex');
    expect(cost.projectTierByQuarter.get('new')?.get('Q3.26')).toBe('flex');
    expect(money(cost.projectCost.get('old')!)).toBe(4000); // 20 × 200 legacy
    expect(money(cost.projectCost.get('new')!)).toBe(2400); // 20 × 120 new
    expect(money(cost.flexValue)).toBe(6400);
  });

  it('the two eras share ONE baseline pool but flex at their own rates', () => {
    // Budget 10 MD, filled in project order: `old` (6 MD simple) fits at €100/day;
    // `new` (20 MD simple) crosses it and flexes at the NEW simple rate (30).
    const cost = computeCost(
      fxState({
        projects: [
          fxProject('old', { order: 0, createdAt: PRE_CUTOFF_ISO }),
          fxProject('new', { order: 1, createdAt: POST_CUTOFF_ISO }),
        ],
        estimateRows: [fxRow('r1', 'old', SIMPLE), fxRow('r2', 'new', SIMPLE)],
        estimates: [fxEstimate('r1', '2026-07', 0.3), fxEstimate('r2', '2026-07', 1)],
      }),
    );
    expect(money(cost.projectCost.get('old')!)).toBe(600); // 6 × 100 baseline
    expect(money(cost.projectCost.get('new')!)).toBe(600); // 20 × 30 new flex
    expect(money(cost.baselineValue)).toBe(600);
    expect(money(cost.flexValue)).toBe(600);
  });

  it('the rate era follows the PROJECT, never the WO or the skill', () => {
    // Same WO, same skill, same MD — only createdAt differs.
    const cost = computeCost(
      fxState({
        projects: [
          fxProject('old', {
            order: 0,
            createdAt: PRE_CUTOFF_ISO,
            woByQuarter: { 'Q3.26': 'WO07' },
          }),
          fxProject('new', {
            order: 1,
            createdAt: POST_CUTOFF_ISO,
            woByQuarter: { 'Q3.26': 'WO07' },
          }),
        ],
        estimateRows: [fxRow('r1', 'old', SIMPLE), fxRow('r2', 'new', SIMPLE)],
        estimates: [fxEstimate('r1', '2026-07', 1), fxEstimate('r2', '2026-07', 1)],
        sows: [fxSow('WO07')],
      }),
    );
    expect(money(cost.projectCost.get('old')!)).toBe(1000); // 20 × 50 legacy
    expect(money(cost.projectCost.get('new')!)).toBe(600); // 20 × 30 new
    expect(money(cost.sowEffective[0].computed)).toBe(1600);
  });
});
