import { describe, expect, it } from 'vitest';
import type { SkillMonthCell } from '@/engine';
import {
  computeCost,
  demandBySkillMonth,
  gapBySkillMonth,
  maxAbsGap,
  supplyBySkillMonth,
} from '@/engine';
import type { SkillProfile } from '@/domain/types';
import { seedState } from './seed';
import { validateAppState } from './validation';

const seed = seedState();

/** Resolve a skill BY NAME, then pull its three monthly cell values (in month order). */
function series(cells: SkillMonthCell[], profiles: SkillProfile[], name: string): number[] {
  const profile = profiles.find((p) => p.name === name);
  if (!profile) throw new Error(`no skill named ${name}`);
  return cells.filter((c) => c.skillProfileId === profile.id).map((c) => c.fte);
}

describe('seedState — shape', () => {
  it('is a valid AppState', () => {
    expect(validateAppState(seed).ok).toBe(true);
  });

  it('has the expected entity counts', () => {
    expect(seed.resources).toHaveLength(12);
    expect(seed.projects).toHaveLength(8);
    expect(seed.skillProfiles).toHaveLength(9);
    expect(seed.sows).toHaveLength(2);
  });

  it('has 6 contracted (Q3.26 WO) + 2 pipeline projects, none descoped, clientEstimate null', () => {
    const contracted = seed.projects.filter((p) => p.woByQuarter['Q3.26'] !== undefined);
    const pipeline = seed.projects.filter((p) => Object.keys(p.woByQuarter).length === 0);
    expect(contracted).toHaveLength(6);
    expect(pipeline).toHaveLength(2);
    expect(seed.projects.some((p) => p.descoped)).toBe(false);
    expect(seed.projects.every((p) => p.clientEstimate === null)).toBe(true);
    // The 2 pipeline projects are the prospective ones.
    expect(pipeline.map((p) => p.name).sort()).toEqual(['Fathom Analytics', 'Girder Refresh']);
    // Contracted split: 5 to SOW-B2, Gateway to SOW-A1.
    expect(seed.projects.filter((p) => p.woByQuarter['Q3.26'] === 'SOW-B2')).toHaveLength(5);
    expect(seed.projects.filter((p) => p.woByQuarter['Q3.26'] === 'SOW-A1')).toHaveLength(1);
  });

  it('every estimate row carries rateOverride null in the seed', () => {
    expect(seed.estimateRows.every((r) => r.rateOverride === null)).toBe(true);
  });

  it('keeps zero-FTE role rows as editable rows with no estimate cells', () => {
    // Beacon Rollout carries two all-zero rows (Test Engineer, Platform Engineer).
    const warehouse = seed.projects.find((p) => p.name === 'Beacon Rollout')!;
    const rows = seed.estimateRows.filter((r) => r.projectId === warehouse.id);
    expect(rows).toHaveLength(4);
  });
});

describe('seedState — supply', () => {
  const supply = supplyBySkillMonth(seed);
  const s = (name: string) => series(supply, seed.skillProfiles, name);

  it('matches the sheet', () => {
    expect(s('Solution Architect')).toEqual([0.75, 1, 1]);
    expect(s('Data Engineer')).toEqual([2, 2, 2]);
    expect(s('Platform Engineer')).toEqual([2.75, 3, 3]);
    expect(s('Test Engineer')).toEqual([1.5, 1.5, 1.5]);
    expect(s('Squad Coordinator')).toEqual([1, 1, 1]);
  });
});

describe('seedState — demand', () => {
  const demand = demandBySkillMonth(seed);
  const d = (name: string) => series(demand, seed.skillProfiles, name);

  it('matches the sheet', () => {
    expect(d('Solution Architect')).toEqual([0.65, 0.65, 0.65]);
    expect(d('Senior Engineer')).toEqual([1, 0.7, 1]);
    expect(d('Data Engineer')).toEqual([3.5, 4, 4]);
    expect(d('Test Engineer')).toEqual([3.2, 3.5, 3.7]);
    expect(d('Platform Engineer')).toEqual([4.3, 4.1, 4.3]);
    expect(d('Squad Coordinator')).toEqual([1, 0, 0]);
  });
});

describe('seedState — gap', () => {
  const gaps = gapBySkillMonth(seed);
  const g = (name: string) =>
    series(
      gaps.map((c) => ({ skillProfileId: c.skillProfileId, monthKey: c.monthKey, fte: c.gap })),
      seed.skillProfiles,
      name,
    );

  it('matches the sheet', () => {
    g('Data Engineer').forEach((v, i) => expect(v).toBeCloseTo([-1.5, -2, -2][i], 6));
    g('Platform Engineer').forEach((v, i) => expect(v).toBeCloseTo([-1.55, -1.1, -1.3][i], 6));
    g('Test Engineer').forEach((v, i) => expect(v).toBeCloseTo([-1.7, -2, -2.2][i], 6));
  });

  it('worst gap is 2.2', () => {
    expect(maxAbsGap(gaps)).toBeCloseTo(2.2, 6);
  });
});

describe('seedState — cost (whole-project, ordered, per-quarter)', () => {
  const cost = computeCost(seed);
  const sow = (code: string) => cost.sowEffective.find((s) => s.code === code)!.effective;
  const tier = (name: string) => {
    const p = seed.projects.find((x) => x.name === name)!;
    return cost.projectTierByQuarter.get(p.id)?.get('Q3.26');
  };

  // Total non-descoped auto MD (Jul 23 / Aug 21 / Sep 22 business days) = 1011.9.
  // The baseline budget (400 MD/quarter) is filled in project order: the first
  // four projects (185.4 + 57.8 + 23 + 108.9 = 375.1 MD) fit and bill entirely
  // at €800; the fifth would push to 507.2 > 400, so it and every project after
  // it bill entirely at flex — no project's man-days are split.
  //
  // Every euro below is MD × a rate from `seed.rateConfig`, and the MD are what
  // the business-day calendar gives. The rate card was scrubbed on 2026-09-11
  // (db/seed.sql says why) and each figure here moved by exactly its tier's
  // ratio — 800/833 for baseline, 500/520 for flex — with no MD, tier or
  // business-day count touched. Any future edit that moves one of these without
  // moving a rate is a real change in the cost engine, not a re-scrub.
  it('single Q3.26 quarter; pooled auto MD ~1011.9, baseline MD ~375.1', () => {
    expect(cost.quarters).toHaveLength(1);
    expect(cost.quarters[0].quarterKey).toBe('Q3.26');
    expect(cost.quarters[0].pooledMD).toBeCloseTo(1011.9, 1);
    expect(cost.quarters[0].baselineMD).toBeCloseTo(375.1, 1);
  });

  it('baseline is filled in list order, hard cutoff at the fifth project', () => {
    expect(tier('Atlas Consolidation')).toBe('baseline');
    expect(tier('Beacon Rollout')).toBe('baseline');
    expect(tier('Cinder Migration')).toBe('baseline');
    expect(tier('Delta Reporting')).toBe('baseline');
    expect(tier('Ember Gateway')).toBe('flex'); // 375.1 + 132.1 = 507.2 > 400
    expect(tier('Fathom Analytics')).toBe('flex');
    expect(tier('Girder Refresh')).toBe('flex');
    expect(tier('Harbour Onboarding')).toBe('flex');
  });

  it('baseline value = 375.1 × 800, flex value = 636.8 × 500', () => {
    expect(cost.baselineValue).toBeCloseTo(300080, 1);
    expect(cost.flexValue).toBeCloseTo(318400, 1);
  });

  it('effective SOW + contracted vs pipeline values', () => {
    // Read off `project.woByQuarter`, not off memory: SOW-B2 carries all four
    // baseline projects (Atlas + Beacon + Cinder + Delta, 375.1 MD × 800) plus
    // Ember Gateway, which is the project the cutoff pushed to flex
    // (132.1 × 500). The names this comment used to carry were the pre-scrub
    // ones and had been wrong since 948b382.
    expect(Math.abs(sow('SOW-B2') - 366130)).toBeLessThanOrEqual(2); // 300080 + 66050
    // SOW-A1 = Harbour Onboarding alone (flex, 314.7 × 500).
    expect(Math.abs(sow('SOW-A1') - 157350)).toBeLessThanOrEqual(2);
    expect(Math.abs(cost.contractedValue - 523480)).toBeLessThanOrEqual(3);
    expect(Math.abs(cost.totalContractValue - 523480)).toBeLessThanOrEqual(3);
    // contracted + pipeline = baseline + flex (all auto effort is accounted for)
    expect(cost.contractedValue + cost.pipelineValue).toBeCloseTo(
      cost.baselineValue + cost.flexValue,
      4,
    );
  });

  it('the 2 pipeline projects (both flex) produce pipelineValue ~95000', () => {
    // Fathom Analytics (108.9) + Girder Refresh (81.1) = 190 MD × 500 — the two
    // projects whose `woByQuarter` is empty, so they are pipeline not contract.
    expect(Math.abs(cost.pipelineValue - 95000)).toBeLessThanOrEqual(3);
    expect(cost.quarters[0].pipelineValue).toBeGreaterThan(0);
  });

  it('every project has a projectCost and projectMD entry', () => {
    for (const p of seed.projects) {
      expect(cost.projectCost.has(p.id)).toBe(true);
      expect(cost.projectMD.has(p.id)).toBe(true);
    }
  });
});
