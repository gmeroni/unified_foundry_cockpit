// THE ORACLE. Pins every UI-facing engine output computed from `seedState()`.
//
// Purpose: the engine / state / persistence layers are being refactored across
// several slices. Nothing in this file describes intent — it records the exact
// numbers the app renders TODAY. If a slice changes any of them, that is either a
// bug or a deliberate decision that must be re-pinned here in the same commit.
//
// `seedState()` is committed source (src/state/seed.ts), so it is the only safe
// oracle base — the real client dataset lives in the gitignored /data/ and must
// never appear in a committed file. `scripts/oracle-live.mjs` (npm run
// oracle:live) is the local-only equivalent for that dataset.
//
// Complements src/state/seed.test.ts, which asserts the same roll-ups as
// *intent* with tolerances ("baseline is filled in list order, hard cutoff at the
// fifth project", sow ±2). This file is the exact-value counterpart: no
// tolerances, no narrative, full structures. Entity counts, the tier rationale
// and the sheet-derived supply/demand series stay documented there.
//
// Project/skill NAMES are used as map keys because seed ids are freshly minted
// nanoids on every call.

import { describe, expect, it } from 'vitest';
import type { AppState, ID } from '@/domain/types';
import { seedState } from '@/state/seed';
import { deriveOfficialContract } from '@/derive/contractOfficial';
import { proratedEstimateByQuarter } from '@/derive/estimateSplit';
import { money, moneyRecord } from '@/test/fixtures';
import { computeCost } from './cost';
import { demandBySkillMonth, supplyBySkillMonth } from './index';
import { gapBySkillMonth } from './gap';
import { orderedQuarters } from './time';

const seed: AppState = seedState();
const cost = computeCost(seed);

const projectName = new Map(seed.projects.map((p) => [p.id, p.name]));
const skillName = new Map(seed.skillProfiles.map((s) => [s.id, s.name]));

/** Map keyed by project ID -> plain object keyed by project NAME (ids are random). */
function byProject<T>(m: Map<ID, T>, mapValue: (v: T) => unknown): Record<string, unknown> {
  return Object.fromEntries(
    [...m].map(([id, v]) => [projectName.get(id) ?? `<unknown:${id}>`, mapValue(v)]),
  );
}

/** skill name -> the skill's per-month series, in the horizon's month order. */
function bySkill(
  cells: Array<{ skillProfileId: ID; monthKey: string; fte: number }>,
): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const c of cells) {
    const name = skillName.get(c.skillProfileId) ?? `<unknown:${c.skillProfileId}>`;
    (out[name] ??= []).push(money(c.fte));
  }
  return out;
}

describe('oracle — seed horizon', () => {
  it('the estimate horizon is the capacity quarter (one quarter, Q3.26)', () => {
    // Every roll-up below is asserted over the FULL estimateMonths horizon. In the
    // seed that horizon happens to equal period.months; a refactor that widens
    // one and not the other shows up here first.
    expect(seed.estimateMonths).toEqual(['2026-07', '2026-08', '2026-09']);
    expect(seed.period.months).toEqual(seed.estimateMonths);
    expect(orderedQuarters(seed.estimateMonths)).toEqual(['Q3.26']);
    expect(seed.projects.every((p) => p.estimateMonths.join() === seed.estimateMonths.join())).toBe(
      true,
    );
  });
});

describe('oracle — computeCost: portfolio totals', () => {
  it('pins contracted / pipeline / baseline / flex to the cent', () => {
    // 375.1 baseline MD × €800 + 636.8 flex MD × €500 (all seed projects are
    // pre-cutoff, so flex is the LEGACY pair — and every flex row here is
    // non-premium, so flexPremiumRate is never reached by the seed at all).
    //
    // These moved on 2026-09-11 when db/seed.sql's rate card was scrubbed of the
    // real day rates. Re-derived as MD × rate rather than copied off the new
    // output: the man-days, the tier assignments and baselineFraction are all
    // bit-identical to what they were, so a figure here that is NOT its MD times
    // one of the two rates means the cost engine moved, not the rate card.
    expect(money(cost.baselineValue)).toBe(300080);
    expect(money(cost.flexValue)).toBe(318400);
    expect(money(cost.contractedValue)).toBe(523480);
    expect(money(cost.totalContractValue)).toBe(523480);
    expect(money(cost.pipelineValue)).toBe(95000);
  });

  it('contracted + pipeline exactly reconciles baseline + flex (no effort lost)', () => {
    expect(money(cost.contractedValue + cost.pipelineValue)).toBe(
      money(cost.baselineValue + cost.flexValue),
    );
  });
});

describe('oracle — computeCost: quarters[]', () => {
  it('pins every field of every quarter entry', () => {
    expect(
      cost.quarters.map((q) => ({
        quarterKey: q.quarterKey,
        pooledMD: money(q.pooledMD),
        baselineMD: money(q.baselineMD),
        baselineFraction: q.baselineFraction,
        baselineValue: money(q.baselineValue),
        flexValue: money(q.flexValue),
        contractedValue: money(q.contractedValue),
        pipelineValue: money(q.pipelineValue),
      })),
    ).toEqual([
      {
        quarterKey: 'Q3.26',
        pooledMD: 1011.9,
        baselineMD: 375.1,
        baselineFraction: 0.37068880324142706,
        baselineValue: 300080,
        flexValue: 318400,
        contractedValue: 523480,
        pipelineValue: 95000,
      },
    ]);
  });
});

describe('oracle — computeCost: SOWs', () => {
  it('pins sowEffective[] in full (code/computed/override/credit/effective)', () => {
    expect(
      cost.sowEffective.map((s) => ({
        code: s.code,
        computed: money(s.computed),
        override: s.override,
        credit: money(s.credit),
        effective: money(s.effective),
      })),
    ).toEqual([
      // SOW-A1 = Harbour Onboarding only (flex, 314.7 MD × 500). The name in
      // this comment was the pre-scrub one and had been wrong since 948b382;
      // project.woByQuarter is the source of truth for it.
      { code: 'SOW-A1', computed: 157350, override: null, credit: 0, effective: 157350 },
      // SOW-B2 = the four baseline projects (375.1 × 800) + Ember Gateway
      // (132.1 × 500), which is the project the hard cutoff pushed to flex.
      { code: 'SOW-B2', computed: 366130, override: null, credit: 0, effective: 366130 },
    ]);
  });

  it('pins sowComputed and sowByQuarter', () => {
    expect(moneyRecord(cost.sowComputed)).toEqual({ 'SOW-A1': 157350, 'SOW-B2': 366130 });
    expect(
      Object.fromEntries([...cost.sowByQuarter].map(([code, m]) => [code, moneyRecord(m)])),
    ).toEqual({
      'SOW-A1': { 'Q3.26': 157350 },
      'SOW-B2': { 'Q3.26': 366130 },
    });
  });

  it('pins pipelineByQuarter (GROSS) and the descoped adjustment (zero in the seed)', () => {
    expect(moneyRecord(cost.pipelineByQuarter)).toEqual({ 'Q3.26': 95000 });
    // No seed project is descoped, so there is no negative pipeline adjustment.
    expect(moneyRecord(cost.descopedEstimateByQuarter)).toEqual({ 'Q3.26': 0 });
    expect(cost.descopedEstimateTotal).toBe(0);
  });
});

describe('oracle — computeCost: per project', () => {
  it('pins projectTierByQuarter for every project', () => {
    expect(byProject(cost.projectTierByQuarter, (m) => Object.fromEntries(m))).toEqual({
      'Atlas Consolidation': { 'Q3.26': 'baseline' },
      'Beacon Rollout': { 'Q3.26': 'baseline' },
      'Cinder Migration': { 'Q3.26': 'baseline' },
      'Delta Reporting': { 'Q3.26': 'baseline' },
      'Ember Gateway': { 'Q3.26': 'flex' },
      'Fathom Analytics': { 'Q3.26': 'flex' },
      'Girder Refresh': { 'Q3.26': 'flex' },
      'Harbour Onboarding': { 'Q3.26': 'flex' },
    });
  });

  it('pins projectCost for every project', () => {
    expect(byProject(cost.projectCost, money)).toEqual({
      // baseline, MD × 800            flex, MD × 500
      'Atlas Consolidation': 148320, // 185.4
      'Beacon Rollout': 46240, //       57.8
      'Cinder Migration': 18400, //     23
      'Delta Reporting': 87120, //      108.9
      'Ember Gateway': 66050, //        132.1
      'Fathom Analytics': 54450, //     108.9
      'Girder Refresh': 40550, //       81.1
      'Harbour Onboarding': 157350, //  314.7
    });
  });

  it('pins projectMD for every project', () => {
    expect(byProject(cost.projectMD, money)).toEqual({
      'Atlas Consolidation': 185.4,
      'Beacon Rollout': 57.8,
      'Cinder Migration': 23,
      'Delta Reporting': 108.9,
      'Ember Gateway': 132.1,
      'Fathom Analytics': 108.9,
      'Girder Refresh': 81.1,
      'Harbour Onboarding': 314.7,
    });
  });

  it('pins projectCostByQuarter for every project', () => {
    expect(byProject(cost.projectCostByQuarter, moneyRecord)).toEqual({
      'Atlas Consolidation': { 'Q3.26': 148320 },
      'Beacon Rollout': { 'Q3.26': 46240 },
      'Cinder Migration': { 'Q3.26': 18400 },
      'Delta Reporting': { 'Q3.26': 87120 },
      'Ember Gateway': { 'Q3.26': 66050 },
      'Fathom Analytics': { 'Q3.26': 54450 },
      'Girder Refresh': { 'Q3.26': 40550 },
      'Harbour Onboarding': { 'Q3.26': 157350 },
    });
  });

  it('per-project totals sum to the portfolio total', () => {
    let sum = 0;
    for (const v of cost.projectCost.values()) sum += v;
    expect(money(sum)).toBe(money(cost.baselineValue + cost.flexValue));
  });
});

describe('oracle — supply / demand / gap over the FULL estimate horizon', () => {
  const months = seed.estimateMonths; // NOT period.months — see the horizon test above
  const supply = supplyBySkillMonth(seed, months);
  const demand = demandBySkillMonth(seed, months);
  const gap = gapBySkillMonth(seed, months);

  it('pins supplyBySkillMonth for all 9 skills × 3 months', () => {
    expect(bySkill(supply)).toEqual({
      'Solution Architect': [0.75, 1, 1],
      'Senior Engineer': [1, 1, 1],
      Engineer: [1, 1, 1],
      'Junior Engineer': [1, 1, 1],
      'Data Engineer': [2, 2, 2],
      'Platform Engineer': [2.75, 3, 3],
      'Test Engineer': [1.5, 1.5, 1.5],
      'Squad Coordinator': [1, 1, 1],
      'Demand Analyst': [0, 0, 0],
    });
  });

  it('pins demandBySkillMonth for all 9 skills × 3 months', () => {
    expect(bySkill(demand)).toEqual({
      'Solution Architect': [0.65, 0.65, 0.65],
      'Senior Engineer': [1, 0.7, 1],
      Engineer: [1, 0.7, 1],
      'Junior Engineer': [1, 1, 1],
      'Data Engineer': [3.5, 4, 4],
      'Platform Engineer': [4.3, 4.1, 4.3],
      'Test Engineer': [3.2, 3.5, 3.7],
      'Squad Coordinator': [1, 0, 0],
      'Demand Analyst': [0, 0, 0],
    });
  });

  it('pins gapBySkillMonth (supply − demand) for all 9 skills × 3 months', () => {
    expect(bySkill(gap.map((c) => ({ ...c, fte: c.gap })))).toEqual({
      'Solution Architect': [0.1, 0.35, 0.35],
      'Senior Engineer': [0, 0.3, 0],
      Engineer: [0, 0.3, 0],
      'Junior Engineer': [0, 0, 0],
      'Data Engineer': [-1.5, -2, -2],
      'Platform Engineer': [-1.55, -1.1, -1.3],
      'Test Engineer': [-1.7, -2, -2.2],
      'Squad Coordinator': [0, 1, 1],
      'Demand Analyst': [0, 0, 0],
    });
  });

  it('every gap cell carries the supply/demand pair it was derived from', () => {
    const supplyByKey = new Map(supply.map((c) => [`${c.skillProfileId}|${c.monthKey}`, c.fte]));
    const demandByKey = new Map(demand.map((c) => [`${c.skillProfileId}|${c.monthKey}`, c.fte]));
    expect(gap).toHaveLength(seed.skillProfiles.length * months.length);
    for (const c of gap) {
      const key = `${c.skillProfileId}|${c.monthKey}`;
      expect(c.supplyFTE).toBe(supplyByKey.get(key));
      expect(c.demandFTE).toBe(demandByKey.get(key));
      expect(money(c.gap)).toBe(money(c.supplyFTE - c.demandFTE));
    }
  });
});

describe('oracle — proratedEstimateByQuarter for every seed project', () => {
  it('is EMPTY for all 8 projects: every seed clientEstimate is null', () => {
    const out: Record<string, Record<string, number>> = {};
    for (const p of seed.projects) {
      const qs = orderedQuarters(p.estimateMonths);
      const actualByQ = cost.projectCostByQuarter.get(p.id);
      let actualTotal = 0;
      for (const q of qs) actualTotal += actualByQ?.get(q) ?? 0;
      out[p.name] = moneyRecord(
        proratedEstimateByQuarter(p.clientEstimate, qs, actualByQ, actualTotal),
      );
    }
    expect(out).toEqual({
      'Atlas Consolidation': {},
      'Beacon Rollout': {},
      'Cinder Migration': {},
      'Delta Reporting': {},
      'Ember Gateway': {},
      'Fathom Analytics': {},
      'Girder Refresh': {},
      'Harbour Onboarding': {},
    });
    // Consequence worth stating: the seed never reaches EITHER weight branch of
    // proratedEstimateByQuarter (it returns early on a null estimate). Both
    // branches are covered by the synthetic fixtures in
    // src/features/demand/estimateSplitProrate.test.ts.
    expect(seed.projects.every((p) => p.clientEstimate === null)).toBe(true);
  });
});

describe('oracle — deriveOfficialContract (the client-facing contract figure)', () => {
  const official = deriveOfficialContract(seed, cost);

  it('pins the whole official roll-up', () => {
    expect({
      quarterKeys: official.quarterKeys,
      contractedByQuarter: moneyRecord(official.contractedByQuarter),
      contractedTotal: money(official.contractedTotal),
      contractedUnphased: money(official.contractedUnphased),
      grossPipelineByQuarter: moneyRecord(official.grossPipelineByQuarter),
      grossPipelineTotal: money(official.grossPipelineTotal),
      descopedByQuarter: moneyRecord(official.descopedByQuarter),
      descopedTotal: money(official.descopedTotal),
      netPipelineByQuarter: moneyRecord(official.netPipelineByQuarter),
      netPipelineTotal: money(official.netPipelineTotal),
    }).toEqual({
      quarterKeys: ['Q3.26'],
      // Every seed clientEstimate is null => the OFFICIAL (estimate-based) view is
      // all zeros even though the engine's Actual contracted value is €544,794.3.
      // That divergence is the point of the official roll-up, and it is exactly
      // what a refactor must not quietly "fix".
      contractedByQuarter: {},
      contractedTotal: 0,
      contractedUnphased: 0,
      grossPipelineByQuarter: { 'Q3.26': 0 },
      grossPipelineTotal: 0,
      descopedByQuarter: { 'Q3.26': 0 },
      descopedTotal: 0,
      netPipelineByQuarter: { 'Q3.26': 0 },
      netPipelineTotal: 0,
    });
  });

  it('pins every OfficialSow', () => {
    expect(
      official.sows.map((s) => ({
        code: s.code,
        label: s.label,
        estimateComputed: money(s.estimateComputed),
        credit: money(s.credit),
        override: s.override,
        effective: money(s.effective),
        estByQuarter: moneyRecord(s.estByQuarter),
        projectCount: s.projectCount,
        order: s.order,
      })),
    ).toEqual([
      {
        code: 'SOW-A1',
        label: undefined,
        estimateComputed: 0,
        credit: 0,
        override: null,
        effective: 0,
        estByQuarter: { 'Q3.26': 0 },
        projectCount: 1,
        order: 0,
      },
      {
        code: 'SOW-B2',
        label: undefined,
        estimateComputed: 0,
        credit: 0,
        override: null,
        effective: 0,
        estByQuarter: { 'Q3.26': 0 },
        projectCount: 5,
        order: 1,
      },
    ]);
  });

  it('pins pipelineEstByProject — the two no-WO projects, at €0 Estimate each', () => {
    // A no-WO quarter is listed when it carries Estimate OR Actual work; the two
    // pipeline projects have Actual work but no client Estimate.
    expect(byProject(official.pipelineEstByProject, moneyRecord)).toEqual({
      'Fathom Analytics': { 'Q3.26': 0 },
      'Girder Refresh': { 'Q3.26': 0 },
    });
  });
});
