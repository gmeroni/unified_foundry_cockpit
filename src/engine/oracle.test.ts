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
    // 375.1 baseline MD × €833 + 636.8 flex MD × €520 (all seed projects are
    // pre-cutoff, so flex is the LEGACY 520/1120 pair).
    expect(money(cost.baselineValue)).toBe(312458.3);
    expect(money(cost.flexValue)).toBe(331136);
    expect(money(cost.contractedValue)).toBe(544794.3);
    expect(money(cost.totalContractValue)).toBe(544794.3);
    expect(money(cost.pipelineValue)).toBe(98800);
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
        baselineValue: 312458.3,
        flexValue: 331136,
        contractedValue: 544794.3,
        pipelineValue: 98800,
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
      // WO05 = Gateway only (flex, 314.7 MD).
      { code: 'WO05', computed: 163644, override: null, credit: 0, effective: 163644 },
      // WO06 = the four baseline projects + EOS Value Dashboard (flex).
      { code: 'WO06', computed: 381150.3, override: null, credit: 0, effective: 381150.3 },
    ]);
  });

  it('pins sowComputed and sowByQuarter', () => {
    expect(moneyRecord(cost.sowComputed)).toEqual({ WO05: 163644, WO06: 381150.3 });
    expect(
      Object.fromEntries([...cost.sowByQuarter].map(([code, m]) => [code, moneyRecord(m)])),
    ).toEqual({
      WO05: { 'Q3.26': 163644 },
      WO06: { 'Q3.26': 381150.3 },
    });
  });

  it('pins pipelineByQuarter (GROSS) and the descoped adjustment (zero in the seed)', () => {
    expect(moneyRecord(cost.pipelineByQuarter)).toEqual({ 'Q3.26': 98800 });
    // No seed project is descoped, so there is no negative pipeline adjustment.
    expect(moneyRecord(cost.descopedEstimateByQuarter)).toEqual({ 'Q3.26': 0 });
    expect(cost.descopedEstimateTotal).toBe(0);
  });
});

describe('oracle — computeCost: per project', () => {
  it('pins projectTierByQuarter for every project', () => {
    expect(byProject(cost.projectTierByQuarter, (m) => Object.fromEntries(m))).toEqual({
      'Governance Roles': { 'Q3.26': 'baseline' },
      'Warehouse Design': { 'Q3.26': 'baseline' },
      'Upload Hub': { 'Q3.26': 'baseline' },
      'Aurora R5 Scaling': { 'Q3.26': 'baseline' },
      'EOS Value Dashboard': { 'Q3.26': 'flex' },
      'Aurora Clinical Alliance': { 'Q3.26': 'flex' },
      'CEE Portfolio': { 'Q3.26': 'flex' },
      'Gateway - Data Visualization': { 'Q3.26': 'flex' },
    });
  });

  it('pins projectCost for every project', () => {
    expect(byProject(cost.projectCost, money)).toEqual({
      'Governance Roles': 154438.2,
      'Warehouse Design': 48147.4,
      'Upload Hub': 19159,
      'Aurora R5 Scaling': 90713.7,
      'EOS Value Dashboard': 68692,
      'Aurora Clinical Alliance': 56628,
      'CEE Portfolio': 42172,
      'Gateway - Data Visualization': 163644,
    });
  });

  it('pins projectMD for every project', () => {
    expect(byProject(cost.projectMD, money)).toEqual({
      'Governance Roles': 185.4,
      'Warehouse Design': 57.8,
      'Upload Hub': 23,
      'Aurora R5 Scaling': 108.9,
      'EOS Value Dashboard': 132.1,
      'Aurora Clinical Alliance': 108.9,
      'CEE Portfolio': 81.1,
      'Gateway - Data Visualization': 314.7,
    });
  });

  it('pins projectCostByQuarter for every project', () => {
    expect(byProject(cost.projectCostByQuarter, moneyRecord)).toEqual({
      'Governance Roles': { 'Q3.26': 154438.2 },
      'Warehouse Design': { 'Q3.26': 48147.4 },
      'Upload Hub': { 'Q3.26': 19159 },
      'Aurora R5 Scaling': { 'Q3.26': 90713.7 },
      'EOS Value Dashboard': { 'Q3.26': 68692 },
      'Aurora Clinical Alliance': { 'Q3.26': 56628 },
      'CEE Portfolio': { 'Q3.26': 42172 },
      'Gateway - Data Visualization': { 'Q3.26': 163644 },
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
      'Delivery Lead': [0.75, 1, 1],
      'Program Director': [1, 1, 1],
      'Change Manager': [1, 1, 1],
      SME: [1, 1, 1],
      Functional: [2, 2, 2],
      'Data Eng': [2.75, 3, 3],
      'Data Viz': [1.5, 1.5, 1.5],
      'Web App': [1, 1, 1],
      Architect: [0, 0, 0],
    });
  });

  it('pins demandBySkillMonth for all 9 skills × 3 months', () => {
    expect(bySkill(demand)).toEqual({
      'Delivery Lead': [0.65, 0.65, 0.65],
      'Program Director': [1, 0.7, 1],
      'Change Manager': [1, 0.7, 1],
      SME: [1, 1, 1],
      Functional: [3.5, 4, 4],
      'Data Eng': [4.3, 4.1, 4.3],
      'Data Viz': [3.2, 3.5, 3.7],
      'Web App': [1, 0, 0],
      Architect: [0, 0, 0],
    });
  });

  it('pins gapBySkillMonth (supply − demand) for all 9 skills × 3 months', () => {
    expect(bySkill(gap.map((c) => ({ ...c, fte: c.gap })))).toEqual({
      'Delivery Lead': [0.1, 0.35, 0.35],
      'Program Director': [0, 0.3, 0],
      'Change Manager': [0, 0.3, 0],
      SME: [0, 0, 0],
      Functional: [-1.5, -2, -2],
      'Data Eng': [-1.55, -1.1, -1.3],
      'Data Viz': [-1.7, -2, -2.2],
      'Web App': [0, 1, 1],
      Architect: [0, 0, 0],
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
      'Governance Roles': {},
      'Warehouse Design': {},
      'Upload Hub': {},
      'Aurora R5 Scaling': {},
      'EOS Value Dashboard': {},
      'Aurora Clinical Alliance': {},
      'CEE Portfolio': {},
      'Gateway - Data Visualization': {},
    });
    // Consequence worth stating: the seed never reaches EITHER weight branch of
    // proratedEstimateByQuarter (it returns early on a null estimate). Both
    // branches are covered by the synthetic fixtures in
    // src/views/Demand/estimateSplitProrate.test.ts.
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
        code: 'WO05',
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
        code: 'WO06',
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
      'Aurora Clinical Alliance': { 'Q3.26': 0 },
      'CEE Portfolio': { 'Q3.26': 0 },
    });
  });
});
