import { describe, expect, it } from 'vitest';
import type { SkillMonthCell } from '../engine/index';
import { computeCost, demandBySkillMonth, gapBySkillMonth, maxAbsGap, supplyBySkillMonth } from '../engine/index';
import type { SkillProfile } from '../domain/types';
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
    expect(pipeline.map((p) => p.name).sort()).toEqual(['Aurora Clinical Alliance', 'CEE Portfolio']);
    // Contracted split: 5 to WO06, Gateway to WO05.
    expect(seed.projects.filter((p) => p.woByQuarter['Q3.26'] === 'WO06')).toHaveLength(5);
    expect(seed.projects.filter((p) => p.woByQuarter['Q3.26'] === 'WO05')).toHaveLength(1);
  });

  it('every estimate row carries rateOverride null in the seed', () => {
    expect(seed.estimateRows.every((r) => r.rateOverride === null)).toBe(true);
  });

  it('keeps zero-FTE role rows as editable rows with no estimate cells', () => {
    // Warehouse Design carries two all-zero rows (Data Viz, Data Eng).
    const warehouse = seed.projects.find((p) => p.name === 'Warehouse Design')!;
    const rows = seed.estimateRows.filter((r) => r.projectId === warehouse.id);
    expect(rows).toHaveLength(4);
  });
});

describe('seedState — supply', () => {
  const supply = supplyBySkillMonth(seed);
  const s = (name: string) => series(supply, seed.skillProfiles, name);

  it('matches the sheet', () => {
    expect(s('Delivery Lead')).toEqual([0.75, 1, 1]);
    expect(s('Functional')).toEqual([2, 2, 2]);
    expect(s('Data Eng')).toEqual([2.75, 3, 3]);
    expect(s('Data Viz')).toEqual([1.5, 1.5, 1.5]);
    expect(s('Web App')).toEqual([1, 1, 1]);
  });
});

describe('seedState — demand', () => {
  const demand = demandBySkillMonth(seed);
  const d = (name: string) => series(demand, seed.skillProfiles, name);

  it('matches the sheet', () => {
    expect(d('Delivery Lead')).toEqual([0.65, 0.65, 0.65]);
    expect(d('Program Director')).toEqual([1, 0.7, 1]);
    expect(d('Functional')).toEqual([3.5, 4, 4]);
    expect(d('Data Viz')).toEqual([3.2, 3.5, 3.7]);
    expect(d('Data Eng')).toEqual([4.3, 4.1, 4.3]);
    expect(d('Web App')).toEqual([1, 0, 0]);
  });
});

describe('seedState — gap', () => {
  const gaps = gapBySkillMonth(seed);
  const g = (name: string) => series(gaps.map((c) => ({ skillProfileId: c.skillProfileId, monthKey: c.monthKey, fte: c.gap })), seed.skillProfiles, name);

  it('matches the sheet', () => {
    g('Functional').forEach((v, i) => expect(v).toBeCloseTo([-1.5, -2, -2][i], 6));
    g('Data Eng').forEach((v, i) => expect(v).toBeCloseTo([-1.55, -1.1, -1.3][i], 6));
    g('Data Viz').forEach((v, i) => expect(v).toBeCloseTo([-1.7, -2, -2.2][i], 6));
  });

  it('worst gap is 2.2', () => {
    expect(maxAbsGap(gaps)).toBeCloseTo(2.2, 6);
  });
});

describe('seedState — cost', () => {
  const cost = computeCost(seed);
  const sow = (code: string) => cost.sowEffective.find((s) => s.code === code)!.effective;

  // All non-descoped auto effort shares one Q3 pool: 821.9 contracted + 190
  // pipeline MD = 1011.9 => f = 420/1011.9 ≈ 0.415 (pipeline is costed the SAME
  // baseline/flex way as contracted; the WO only decides attribution).
  it('single Q3.26 quarter, pooled MD ~ 1011.9 and baseline fraction ~ 0.415', () => {
    expect(cost.quarters).toHaveLength(1);
    expect(cost.quarters[0].quarterKey).toBe('Q3.26');
    expect(cost.quarters[0].pooledMD).toBeCloseTo(1011.9, 1);
    expect(cost.quarters[0].baselineFraction).toBeCloseTo(0.415, 3);
  });

  it('baseline value is min(pool,420) x 833 = 349860 (pool > 420)', () => {
    expect(cost.baselineValue).toBeCloseTo(349860, 4);
  });

  it('effective SOW + contracted vs pipeline values', () => {
    expect(Math.abs(sow('WO06') - 373753)).toBeLessThanOrEqual(2);
    expect(Math.abs(sow('WO05') - 204528)).toBeLessThanOrEqual(2);
    expect(Math.abs(cost.contractedValue - 578280)).toBeLessThanOrEqual(3);
    expect(Math.abs(cost.totalContractValue - 578280)).toBeLessThanOrEqual(3);
    // contracted + pipeline = baseline + flex (all auto effort is accounted for)
    expect(cost.contractedValue + cost.pipelineValue).toBeCloseTo(
      cost.baselineValue + cost.flexValue,
      4,
    );
  });

  it('the 2 pipeline projects produce a positive (pooled) pipelineValue', () => {
    expect(Math.abs(cost.pipelineValue - 123484)).toBeLessThanOrEqual(3);
    expect(cost.quarters[0].pipelineValue).toBeGreaterThan(0);
  });

  it('every project has a projectCost and projectMD entry', () => {
    for (const p of seed.projects) {
      expect(cost.projectCost.has(p.id)).toBe(true);
      expect(cost.projectMD.has(p.id)).toBe(true);
    }
  });
});
