import { describe, expect, it } from 'vitest';
import type { AppState, EstimateRow, Project } from '@/domain/types';
import { seedState } from '@/state/seed';
import { changeUnits } from '@/state/pageOwnership';
import { mergeProblems, mergeScenario, threeWayDiff, type ItemChange } from './diff';
import { planFingerprint } from './plan';

// Every test starts from three independent copies of one plan: the base a
// scenario was copied from, the scenario, and the live plan.
function three(): { base: AppState; scenario: AppState; live: AppState } {
  return { base: seedState(), scenario: seedState(), live: seedState() };
}

const cellOf = (s: AppState, rowId: string, monthKey: string) =>
  s.estimates.find((e) => e.rowId === rowId && e.monthKey === monthKey);

function setCell(s: AppState, rowId: string, monthKey: string, fte: number): void {
  s.estimates = s.estimates.filter((e) => !(e.rowId === rowId && e.monthKey === monthKey));
  if (fte > 0) s.estimates.push({ rowId, monthKey, fte });
}

function patchProject(s: AppState, id: string, patch: Partial<Project>): void {
  s.projects = s.projects.map((p) => (p.id === id ? { ...p, ...patch } : p));
}

function removeProject(s: AppState, id: string): void {
  const rows = new Set(s.estimateRows.filter((r) => r.projectId === id).map((r) => r.id));
  s.projects = s.projects.filter((p) => p.id !== id);
  s.estimateRows = s.estimateRows.filter((r) => r.projectId !== id);
  s.estimates = s.estimates.filter((e) => !rows.has(e.rowId));
}

const ids = (cs: readonly ItemChange[]) => cs.map((c) => c.id);

describe('threeWayDiff', () => {
  it('finds nothing when the scenario is the base', () => {
    const { base, scenario, live } = three();
    setCell(live, 'row-01', '2026-07', 3); // the live plan moved; the scenario did not
    expect(threeWayDiff(base, scenario, live).changes).toEqual([]);
  });

  it('a scenario-only change is clean', () => {
    const { base, scenario, live } = three();
    setCell(scenario, 'row-01', '2026-07', 2.5);
    const d = threeWayDiff(base, scenario, live);
    expect(ids(d.clean)).toEqual(['estimate:row-01@2026-07']);
    expect(d.conflicts).toEqual([]);
    expect(d.clean[0]).toMatchObject({ base: 1, scenario: 2.5, live: 1, projectId: 'prj-01' });
  });

  it('a change both made identically is "same", neither clean nor a conflict', () => {
    const { base, scenario, live } = three();
    setCell(scenario, 'row-01', '2026-07', 2);
    setCell(live, 'row-01', '2026-07', 2);
    const d = threeWayDiff(base, scenario, live);
    expect(d.changes.map((c) => c.status)).toEqual(['same']);
    expect(d.clean).toEqual([]);
    expect(d.conflicts).toEqual([]);
  });

  it('a value both changed differently is a conflict', () => {
    const { base, scenario, live } = three();
    setCell(scenario, 'row-01', '2026-07', 2);
    setCell(live, 'row-01', '2026-07', 3);
    const d = threeWayDiff(base, scenario, live);
    expect(ids(d.conflicts)).toEqual(['estimate:row-01@2026-07']);
    expect(d.conflicts[0]).toMatchObject({ base: 1, scenario: 2, live: 3 });
  });

  it('compares records field by field: different fields of one project do not collide', () => {
    const { base, scenario, live } = three();
    patchProject(scenario, 'prj-02', { name: 'Renamed in scenario' });
    patchProject(live, 'prj-02', { clientEstimate: 12345 });
    const d = threeWayDiff(base, scenario, live);
    expect(ids(d.clean)).toEqual(['project:prj-02#name']);
    expect(d.conflicts).toEqual([]);
  });

  it('one field both changed differently is a field conflict, the rest stays clean', () => {
    const { base, scenario, live } = three();
    patchProject(scenario, 'prj-02', { name: 'Scenario name', descoped: true });
    patchProject(live, 'prj-02', { name: 'Live name' });
    const d = threeWayDiff(base, scenario, live);
    expect(ids(d.conflicts)).toEqual(['project:prj-02#name']);
    expect(ids(d.clean)).toEqual(['project:prj-02#descoped']);
  });

  it('treats a 0 FTE cell as no cell', () => {
    const { base, scenario, live } = three();
    scenario.estimates.push({ rowId: 'row-01', monthKey: '2027-01', fte: 0 });
    expect(threeWayDiff(base, scenario, live).changes).toEqual([]);
  });

  it('treats null and absent as equal on optional fields', () => {
    const { base, scenario, live } = three();
    // The stored side omits a NULL column; the browser may hold it as null.
    base.sows = base.sows.map((s) => ({ ...s, overrideValue: null, owner: null }));
    scenario.sows = scenario.sows.map((s) => ({ ...s, overrideValue: null, owner: null }));
    live.sows = live.sows.map((s) => {
      const rest = { ...s };
      delete rest.overrideValue;
      delete rest.owner;
      return rest;
    });
    expect(threeWayDiff(base, scenario, live).changes).toEqual([]);
  });

  it('an addition is one whole-item change, grouped under its project', () => {
    const { base, scenario, live } = three();
    const row: EstimateRow = {
      id: 'row-new',
      projectId: 'prj-03',
      roleLabel: 'Analyst',
      skillProfileId: 'sk-02',
      order: 99,
      rateOverride: null,
    };
    scenario.estimateRows.push(row);
    setCell(scenario, 'row-new', '2026-08', 1);
    const d = threeWayDiff(base, scenario, live);
    expect(ids(d.clean)).toEqual(['row:row-new', 'estimate:row-new@2026-08']);
    expect(d.clean.every((c) => c.field === null && c.projectId === 'prj-03')).toBe(true);
  });

  it('a removal the live plan did not touch is clean, and still groups under its project', () => {
    const { base, scenario, live } = three();
    removeProject(scenario, 'prj-07');
    const d = threeWayDiff(base, scenario, live);
    expect(d.conflicts).toEqual([]);
    expect(d.clean[0]).toMatchObject({ id: 'project:prj-07', scenario: undefined });
    expect(d.clean.every((c) => c.projectId === 'prj-07')).toBe(true);
  });

  it('removed on one side and edited on the other is a whole-record conflict', () => {
    const { base, scenario, live } = three();
    removeProject(scenario, 'prj-07');
    patchProject(live, 'prj-07', { description: 'edited live' });
    const d = threeWayDiff(base, scenario, live);
    expect(ids(d.conflicts)).toEqual(['project:prj-07']);
    expect(d.conflicts[0]!.field).toBeNull();
  });

  it('an item both sides added with different content is a conflict', () => {
    const { base, scenario, live } = three();
    scenario.businessDayOverrides.push({ monthKey: '2026-10', businessDays: 20 });
    live.businessDayOverrides.push({ monthKey: '2026-10', businessDays: 19 });
    expect(ids(threeWayDiff(base, scenario, live).conflicts)).toEqual(['days:2026-10']);
  });

  it('diffs each rate on its own', () => {
    const { base, scenario, live } = three();
    scenario.rateConfig = { ...scenario.rateConfig, baselineRate: 900, flexSimpleRate: 600 };
    live.rateConfig = { ...live.rateConfig, baselineRate: 850 };
    const d = threeWayDiff(base, scenario, live);
    expect(ids(d.clean)).toEqual(['rate:flexSimpleRate']);
    expect(ids(d.conflicts)).toEqual(['rate:baselineRate']);
  });

  it('never reports what is not plan content', () => {
    const { base, scenario, live } = three();
    scenario.meta = { ...scenario.meta, appName: 'other' };
    scenario.schemaVersion += 1;
    scenario.estimateMonths = ['2026-07'];
    scenario.deliveryConfig = { ...scenario.deliveryConfig, mdPerSp: 9 };
    expect(threeWayDiff(base, scenario, live).changes).toEqual([]);
  });
});

describe('mergeScenario', () => {
  it('returns the live plan itself when nothing applies', () => {
    const { base, scenario, live } = three();
    expect(mergeScenario(base, scenario, live)).toBe(live);
  });

  it('applies clean changes and keeps every live change the scenario did not make', () => {
    const { base, scenario, live } = three();
    setCell(scenario, 'row-01', '2026-07', 2.5);
    patchProject(scenario, 'prj-02', { name: 'Renamed' });
    setCell(live, 'row-02', '2026-08', 4);
    patchProject(live, 'prj-02', { clientEstimate: 777 });
    const merged = mergeScenario(base, scenario, live);
    expect(cellOf(merged, 'row-01', '2026-07')?.fte).toBe(2.5);
    expect(cellOf(merged, 'row-02', '2026-08')?.fte).toBe(4);
    expect(merged.projects.find((p) => p.id === 'prj-02')).toMatchObject({
      name: 'Renamed',
      clientEstimate: 777,
    });
  });

  it('keeps the live value on a conflict unless the person picks the scenario', () => {
    const { base, scenario, live } = three();
    setCell(scenario, 'row-01', '2026-07', 2);
    setCell(live, 'row-01', '2026-07', 3);
    expect(cellOf(mergeScenario(base, scenario, live), 'row-01', '2026-07')?.fte).toBe(3);
    const picked = mergeScenario(base, scenario, live, new Set(['estimate:row-01@2026-07']));
    expect(cellOf(picked, 'row-01', '2026-07')?.fte).toBe(2);
  });

  it('resolves field conflicts one field at a time', () => {
    const { base, scenario, live } = three();
    patchProject(scenario, 'prj-02', { name: 'S', description: 'S desc' });
    patchProject(live, 'prj-02', { name: 'L', description: 'L desc' });
    const merged = mergeScenario(base, scenario, live, new Set(['project:prj-02#description']));
    expect(merged.projects.find((p) => p.id === 'prj-02')).toMatchObject({
      name: 'L',
      description: 'S desc',
    });
  });

  it('does not mutate any of its inputs', () => {
    const { base, scenario, live } = three();
    patchProject(scenario, 'prj-02', { name: 'S' });
    setCell(scenario, 'row-01', '2026-07', 2);
    const before = JSON.stringify([base, scenario, live]);
    mergeScenario(base, scenario, live);
    expect(JSON.stringify([base, scenario, live])).toBe(before);
  });

  it('places an added project after its scenario predecessor and re-derives the horizon', () => {
    const { base, scenario, live } = three();
    const added: Project = {
      ...scenario.projects[2]!,
      id: 'prj-new',
      name: 'New one',
      estimateMonths: ['2026-10', '2026-11', '2026-12'],
      woByQuarter: {},
    };
    scenario.projects.splice(3, 0, added);
    live.projects = [...live.projects].reverse(); // the live plan reordered meanwhile
    const merged = mergeScenario(base, scenario, live);
    const order = merged.projects.map((p) => p.id);
    expect(order.indexOf('prj-new')).toBe(order.indexOf('prj-03') + 1);
    expect(merged.estimateMonths).toEqual([
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
    ]);
  });

  it('prunes plan links of a project the merge removes, and keeps the others', () => {
    const { base, scenario, live } = three();
    const link = (projectId: string) =>
      ({ projectId, planKey: `k-${projectId}` }) as unknown as AppState['planLinks'][number];
    for (const s of [base, scenario, live]) s.planLinks = [link('prj-01'), link('prj-07')];
    removeProject(scenario, 'prj-07');
    const merged = mergeScenario(base, scenario, live);
    expect(merged.planLinks.map((l) => l.projectId)).toEqual(['prj-01']);
  });

  it('keeps the live schemaVersion, meta and Delivery Monitor fields', () => {
    const { base, scenario, live } = three();
    setCell(scenario, 'row-01', '2026-07', 2);
    scenario.meta = { ...scenario.meta, appName: 'scenario' };
    scenario.deliveryConfig = { ...scenario.deliveryConfig, mdPerSp: 9 };
    const merged = mergeScenario(base, scenario, live);
    expect(merged.meta).toBe(live.meta);
    expect(merged.schemaVersion).toBe(live.schemaVersion);
    expect(merged.deliveryConfig).toBe(live.deliveryConfig);
    expect(merged.tagRules).toBe(live.tagRules);
    expect(merged.burnArchive).toBe(live.burnArchive);
  });

  it('applies a rate change and the period', () => {
    const { base, scenario, live } = three();
    scenario.rateConfig = { ...scenario.rateConfig, baselineRate: 900 };
    scenario.period = { label: 'Q4.26', months: ['2026-10', '2026-11', '2026-12'] };
    const merged = mergeScenario(base, scenario, live);
    expect(merged.rateConfig.baselineRate).toBe(900);
    expect(merged.rateConfig.flexSimpleRate).toBe(live.rateConfig.flexSimpleRate);
    expect(merged.period).toEqual(scenario.period);
  });

  it('applies roster and allocation additions and removals', () => {
    const { base, scenario, live } = three();
    scenario.resourceQuarters.push({ resourceId: 'res-01', quarterKey: 'Q4.26' });
    scenario.allocations.push({ resourceId: 'res-01', weekKey: '2026-10-W1', fte: 1 });
    scenario.allocations = scenario.allocations.filter(
      (a) => !(a.resourceId === 'res-01' && a.weekKey === '2026-07-W2'),
    );
    const merged = mergeScenario(base, scenario, live);
    expect(merged.resourceQuarters).toContainEqual({ resourceId: 'res-01', quarterKey: 'Q4.26' });
    expect(merged.allocations).toContainEqual({
      resourceId: 'res-01',
      weekKey: '2026-10-W1',
      fte: 1,
    });
    expect(
      merged.allocations.some((a) => a.resourceId === 'res-01' && a.weekKey === '2026-07-W2'),
    ).toBe(false);
    expect(mergeProblems(merged)).toEqual([]);
  });

  it('touches only the pages the scenario changed (the apply access check reads this)', () => {
    const { base, scenario, live } = three();
    setCell(scenario, 'row-01', '2026-07', 2);
    const merged = mergeScenario(base, scenario, live);
    expect(changeUnits(live, merged).flatMap((u) => u.pages)).toEqual(['estimates']);

    const team = three();
    team.scenario.allocations = team.scenario.allocations.map((a, i) =>
      i === 0 ? { ...a, fte: 0.5 } : a,
    );
    const mergedTeam = mergeScenario(team.base, team.scenario, team.live);
    expect([...new Set(changeUnits(team.live, mergedTeam).flatMap((u) => u.pages))]).toEqual([
      'team',
    ]);
  });
});

describe('the merge as a whole', () => {
  // A deterministic pseudo-random walk of edits, so the properties below hold
  // for many shapes of change rather than the handful written out above.
  function rng(seed: number) {
    let x = seed;
    return () => {
      x = (x * 1103515245 + 12345) & 0x7fffffff;
      return x / 0x7fffffff;
    };
  }
  function mutate(s: AppState, seed: number, steps: number): void {
    const r = rng(seed);
    for (let i = 0; i < steps; i++) {
      const pick = r();
      if (pick < 0.35 && s.estimates.length > 0) {
        const e = s.estimates[Math.floor(r() * s.estimates.length)]!;
        setCell(s, e.rowId, e.monthKey, Math.round(r() * 8) / 2);
      } else if (pick < 0.5 && s.allocations.length > 0) {
        const at = Math.floor(r() * s.allocations.length);
        s.allocations = s.allocations.map((a, j) =>
          j === at ? { ...a, fte: Math.round(r() * 4) / 4 + 0.25 } : a,
        );
      } else if (pick < 0.65) {
        const p = s.projects[Math.floor(r() * s.projects.length)]!;
        patchProject(s, p.id, { clientEstimate: Math.round(r() * 100000) });
      } else if (pick < 0.75) {
        const p = s.projects[Math.floor(r() * s.projects.length)]!;
        patchProject(s, p.id, { name: `${p.name}+` });
      } else if (pick < 0.85 && s.estimateRows.length > 0) {
        const row = s.estimateRows[Math.floor(r() * s.estimateRows.length)]!;
        setCell(s, row.id, '2026-09', 1 + Math.round(r() * 3));
      } else if (pick < 0.92) {
        s.rateConfig = { ...s.rateConfig, flexSimpleRate: s.rateConfig.flexSimpleRate + 10 };
      } else if (s.projects.length > 4) {
        removeProject(s, s.projects[s.projects.length - 1]!.id);
      }
    }
  }

  for (const seed of [1, 2, 3, 5, 8, 13, 21, 34]) {
    it(`with the live plan unchanged, applying gives the scenario's content (seed ${seed})`, () => {
      const { base, scenario, live } = three();
      mutate(scenario, seed, 12);
      const merged = mergeScenario(base, scenario, live);
      expect(planFingerprint(merged)).toBe(planFingerprint(scenario));
      expect(threeWayDiff(base, scenario, live).conflicts).toEqual([]);
      expect(mergeProblems(merged)).toEqual([]);
    });

    it(`with the scenario unchanged, applying gives the live plan back (seed ${seed})`, () => {
      const { base, scenario, live } = three();
      mutate(live, seed, 12);
      expect(mergeScenario(base, scenario, live)).toBe(live);
    });

    it(`taking every conflict from the scenario gives the scenario's content (seed ${seed})`, () => {
      const { base, scenario, live } = three();
      mutate(scenario, seed, 12);
      mutate(live, seed * 7 + 1, 12);
      const d = threeWayDiff(base, scenario, live);
      const merged = mergeScenario(base, scenario, live, new Set(d.conflicts.map((c) => c.id)), d);
      // Everything the scenario changed is the scenario's; what only the live
      // plan changed is still the live plan's. So re-diffing the merged plan
      // against the scenario from the same base leaves nothing to apply.
      const again = threeWayDiff(base, scenario, merged);
      expect(again.clean).toEqual([]);
      expect(again.conflicts).toEqual([]);
    });

    it(`keeping every conflict live leaves each conflict at its live value (seed ${seed})`, () => {
      const { base, scenario, live } = three();
      mutate(scenario, seed, 12);
      mutate(live, seed * 7 + 1, 12);
      const d = threeWayDiff(base, scenario, live);
      const merged = mergeScenario(base, scenario, live, new Set(), d);
      const after = threeWayDiff(base, scenario, merged);
      expect(ids(after.conflicts)).toEqual(ids(d.conflicts));
      expect(after.clean).toEqual([]);
    });
  }
});

describe('mergeProblems', () => {
  it('passes the seed', () => {
    expect(mergeProblems(seedState())).toEqual([]);
  });

  it('catches a cell whose row the live plan removed, when the person takes the scenario', () => {
    const { base, scenario, live } = three();
    setCell(scenario, 'row-01', '2026-07', 2);
    removeProject(live, 'prj-01');
    const d = threeWayDiff(base, scenario, live);
    expect(ids(d.conflicts)).toEqual(['estimate:row-01@2026-07']);
    expect(mergeProblems(mergeScenario(base, scenario, live, new Set(), d))).toEqual([]);
    const taken = mergeScenario(base, scenario, live, new Set(['estimate:row-01@2026-07']), d);
    expect(mergeProblems(taken)).toContain('estimate:row-01@2026-07 belongs to a row that is gone');
  });

  it('catches an allocation off the roster', () => {
    const s = seedState();
    s.allocations.push({ resourceId: 'res-01', weekKey: '2027-01-W1', fte: 1 });
    expect(mergeProblems(s)).toEqual([
      'allocation:res-01@2027-01-W1 is for a quarter the person is not on the roster for',
    ]);
  });

  it('catches every dangling reference the database would refuse', () => {
    const s = seedState();
    s.resources.push({
      id: 'res-x',
      name: 'X',
      area: 'Platform',
      skillProfileId: 'sk-gone',
      order: 99,
    });
    s.resourceQuarters.push({ resourceId: 'res-gone', quarterKey: 'Q3.26' });
    s.allocations.push({ resourceId: 'res-gone', weekKey: '2026-07-W1', fte: 1 });
    patchProject(s, 'prj-01', { woByQuarter: { 'Q3.26': 'SOW-GONE' } });
    patchProject(s, 'prj-02', { descoped: true, creditWo: 'SOW-GONE' });
    s.estimateRows.push({
      ...s.estimateRows[0]!,
      id: 'row-x',
      projectId: 'prj-gone',
      skillProfileId: 'sk-gone',
    });
    const problems = mergeProblems(s);
    expect(problems).toEqual(
      expect.arrayContaining([
        'resource:res-x names a skill profile that is gone',
        'roster:res-gone@Q3.26 names a person who is gone',
        'allocation:res-gone@2026-07-W1 names a person who is gone',
        'project:prj-01 assigns Q3.26 to a Work Order that is gone',
        'project:prj-02 credits a Work Order that is gone',
        'row:row-x belongs to a project that is gone',
        'row:row-x names a skill profile that is gone',
      ]),
    );
  });

  it('includes the app validator', () => {
    const s = seedState();
    s.estimates.push({ rowId: 'row-01', monthKey: '2026-08', fte: -1 });
    expect(mergeProblems(s).length).toBeGreaterThan(0);
  });
});
