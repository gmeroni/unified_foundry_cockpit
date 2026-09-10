import { beforeEach, describe, expect, it } from 'vitest';
import { computeCost, quarterKeyOf, quarterMonths } from '@/engine';
import { useStore } from './store';

const s = () => useStore.getState();

beforeEach(() => {
  s().resetToSeed();
});

describe('setAllocation', () => {
  it('upserts a cell, then removes it when set to 0', () => {
    const r = s().addResource({
      name: 'temp',
      area: 'Delivery',
      skillProfileId: s().data.skillProfiles[0].id,
    });

    s().setAllocation(r.id, '2026-07-W1', 0.5);
    let cell = s().data.allocations.find(
      (a) => a.resourceId === r.id && a.weekKey === '2026-07-W1',
    );
    expect(cell?.fte).toBe(0.5);

    s().setAllocation(r.id, '2026-07-W1', 1);
    cell = s().data.allocations.find((a) => a.resourceId === r.id && a.weekKey === '2026-07-W1');
    expect(cell?.fte).toBe(1);
    expect(s().data.allocations.filter((a) => a.resourceId === r.id)).toHaveLength(1);

    s().setAllocation(r.id, '2026-07-W1', 0);
    expect(
      s().data.allocations.find((a) => a.resourceId === r.id && a.weekKey === '2026-07-W1'),
    ).toBeUndefined();
  });
});

describe('per-project estimate horizon', () => {
  it('extendProjectHorizon(end, 1) appends the project’s next month; global union tracks it', () => {
    const p = s().addProject('temp'); // starts on the capacity quarter (Q3)
    expect(p.estimateMonths).toEqual(['2026-07', '2026-08', '2026-09']);

    const added = s().extendProjectHorizon(p.id, { edge: 'end', months: 1 });
    expect(added).toBe('2026-10');

    const updated = s().data.projects.find((x) => x.id === p.id)!;
    expect(updated.estimateMonths).toEqual(['2026-07', '2026-08', '2026-09', '2026-10']);
    // The global horizon is the union across projects, so it now includes Oct.
    expect(s().data.estimateMonths).toContain('2026-10');
  });

  it('extendProjectHorizon(end, 3) appends the next full calendar quarter (3 months)', () => {
    const p = s().addProject('temp');
    const added = s().extendProjectHorizon(p.id, { edge: 'end', months: 3 });
    expect(added).toBe('Q4.26');
    expect(s().data.projects.find((x) => x.id === p.id)!.estimateMonths).toEqual([
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
    ]);
    // Chains forward across years.
    expect(s().extendProjectHorizon(p.id, { edge: 'end', months: 3 })).toBe('Q1.27');
    expect(s().data.projects.find((x) => x.id === p.id)!.estimateMonths).toContain('2027-03');
  });

  it('removeProjectEstimateMonth pops the last month + its estimates; keeps at least one', () => {
    const p = s().addProject('temp');
    s().extendProjectHorizon(p.id, { edge: 'end', months: 1 }); // 2026-10
    const row = s().addEstimateRow(p.id, 'Security Engineer', s().data.skillProfiles[5].id);
    s().setEstimate(row.id, '2026-10', 2);
    expect(s().data.estimates.some((e) => e.monthKey === '2026-10' && e.rowId === row.id)).toBe(
      true,
    );

    s().removeProjectEstimateMonth(p.id, '2026-10');
    expect(s().data.projects.find((x) => x.id === p.id)!.estimateMonths).toEqual([
      '2026-07',
      '2026-08',
      '2026-09',
    ]);
    expect(s().data.estimates.some((e) => e.monthKey === '2026-10' && e.rowId === row.id)).toBe(
      false,
    );
  });

  it('extendProjectHorizon(start, 1) prepends the previous month (extends earlier)', () => {
    const p = s().addProject('temp'); // Q3: Jul, Aug, Sep
    const added = s().extendProjectHorizon(p.id, { edge: 'start', months: 1 });
    expect(added).toBe('2026-06');
    expect(s().data.projects.find((x) => x.id === p.id)!.estimateMonths).toEqual([
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
    ]);
    // Chains further back.
    expect(s().extendProjectHorizon(p.id, { edge: 'start', months: 1 })).toBe('2026-05');
  });

  it('extendProjectHorizon(start, 3) prepends the whole previous quarter', () => {
    const p = s().addProject('temp'); // Q3
    const added = s().extendProjectHorizon(p.id, { edge: 'start', months: 3 });
    expect(added).toBe('Q2.26');
    expect(s().data.projects.find((x) => x.id === p.id)!.estimateMonths).toEqual([
      '2026-04',
      '2026-05',
      '2026-06',
      '2026-07',
      '2026-08',
      '2026-09',
    ]);
  });

  it('projects hold independent horizons; the global union spans them all', () => {
    const a = s().addProject('A');
    const b = s().addProject('B');
    s().extendProjectHorizon(a.id, { edge: 'end', months: 3 }); // A: Q3 + Q4
    // B stays Q3-only.
    expect(s().data.projects.find((x) => x.id === b.id)!.estimateMonths).toEqual([
      '2026-07',
      '2026-08',
      '2026-09',
    ]);
    expect(s().data.estimateMonths).toContain('2026-12'); // union carries A's Q4
  });
});

describe('setProjectFundingSplit', () => {
  it('sets, updates, and clears an advanced dual-funding split', () => {
    const p = s().data.projects[0];
    expect(p.fundingSplit).toBeNull();

    s().setProjectFundingSplit(p.id, { secondarySource: 'D&A', secondaryPct: 40 });
    expect(s().data.projects.find((x) => x.id === p.id)!.fundingSplit).toEqual({
      secondarySource: 'D&A',
      secondaryPct: 40,
    });

    s().setProjectFundingSplit(p.id, null);
    expect(s().data.projects.find((x) => x.id === p.id)!.fundingSplit).toBeNull();
  });
});

describe('setEstimate', () => {
  it('upserts a cell, then removes it when set to 0', () => {
    const p = s().addProject('temp project');
    const row = s().addEstimateRow(p.id, 'Security Engineer', s().data.skillProfiles[5].id);

    s().setEstimate(row.id, '2026-08', 0.75);
    expect(
      s().data.estimates.find((e) => e.rowId === row.id && e.monthKey === '2026-08')?.fte,
    ).toBe(0.75);

    s().setEstimate(row.id, '2026-08', 0);
    expect(
      s().data.estimates.find((e) => e.rowId === row.id && e.monthKey === '2026-08'),
    ).toBeUndefined();
  });
});

describe('cascading removals', () => {
  it('removeResource drops the resource and its allocations', () => {
    const resource = s().data.resources.find((r) => r.name === 'Ada Whitfield')!;
    expect(s().data.allocations.some((a) => a.resourceId === resource.id)).toBe(true);

    s().removeResource(resource.id);

    expect(s().data.resources.some((r) => r.id === resource.id)).toBe(false);
    expect(s().data.allocations.some((a) => a.resourceId === resource.id)).toBe(false);
  });

  it('removeProject cascades its estimate rows and estimates', () => {
    const project = s().data.projects.find((p) => p.name === 'Harbour Onboarding')!;
    const rowIds = s()
      .data.estimateRows.filter((r) => r.projectId === project.id)
      .map((r) => r.id);
    expect(rowIds.length).toBeGreaterThan(0);

    s().removeProject(project.id);

    expect(s().data.projects.some((p) => p.id === project.id)).toBe(false);
    expect(s().data.estimateRows.some((r) => r.projectId === project.id)).toBe(false);
    expect(s().data.estimates.some((e) => rowIds.includes(e.rowId))).toBe(false);
  });
});

describe('removeSkillProfile — guarded', () => {
  it('refuses removal when the profile is referenced', () => {
    const inUse = s().data.skillProfiles.find((p) => p.name === 'Platform Engineer')!;
    const result = s().removeSkillProfile(inUse.id);

    expect(result.ok).toBe(false);
    expect(result.usage!.resources).toBeGreaterThan(0);
    expect(result.usage!.estimateRows).toBeGreaterThan(0);
    expect(s().data.skillProfiles.some((p) => p.id === inUse.id)).toBe(true);
  });

  it('removes an unreferenced profile', () => {
    const unused = s().data.skillProfiles.find((p) => p.name === 'Demand Analyst')!;
    const result = s().removeSkillProfile(unused.id);

    expect(result.ok).toBe(true);
    expect(s().data.skillProfiles.some((p) => p.id === unused.id)).toBe(false);
  });
});

describe('updateProject', () => {
  it('changes attributes (name, descoped, clientEstimate, fundingSource)', () => {
    const project = s().data.projects[0];
    s().updateProject(project.id, {
      name: 'Renamed',
      descoped: true,
      clientEstimate: 12345,
      fundingSource: 'D&A',
    });

    const updated = s().data.projects.find((p) => p.id === project.id)!;
    expect(updated.name).toBe('Renamed');
    expect(updated.descoped).toBe(true);
    expect(updated.clientEstimate).toBe(12345);
    expect(updated.fundingSource).toBe('D&A');
    // woByQuarter is untouched by updateProject.
    expect(updated.woByQuarter).toEqual(project.woByQuarter);
  });

  it('descoping a project removes it from its WO contract value', () => {
    const gateway = s().data.projects.find((p) => p.name === 'Harbour Onboarding')!;
    expect(computeCost(s().data).sowComputed.get('SOW-A1') ?? 0).toBeGreaterThan(0);

    s().updateProject(gateway.id, { descoped: true });

    // Gateway is the only SOW-A1 project; descoped => excluded from cost entirely.
    expect(computeCost(s().data).sowComputed.get('SOW-A1') ?? 0).toBe(0);
  });
});

describe('duplicateProject', () => {
  it('copies roles + shifted FTE into the target quarter, split off + pipeline', () => {
    const src = s().data.projects.find((p) =>
      s().data.estimateRows.some((r) => r.projectId === p.id),
    )!;
    const srcMonths = [...src.estimateMonths].sort();
    const srcRows = s().data.estimateRows.filter((r) => r.projectId === src.id);
    const srcRowIds = new Set(srcRows.map((r) => r.id));
    const srcCells = s().data.estimates.filter((e) => srcRowIds.has(e.rowId));

    const target = 'Q1.28';
    const copy = s().duplicateProject(src.id, target)!;
    expect(copy).toBeTruthy();

    // Defaults: renamed, split off, every quarter pipeline, active, no credit.
    expect(copy.name).toBe(`${src.name} (copy)`);
    expect(copy.fundingSplit).toBeNull();
    expect(copy.woByQuarter).toEqual({});
    expect(copy.descoped).toBe(false);
    expect(copy.creditWo).toBeNull();

    // Horizon shifted so the source's first quarter aligns to the target.
    const idx = (mk: string) => {
      const [y, m] = mk.split('-').map(Number);
      return y * 12 + (m - 1);
    };
    const fromIdx = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
    const shift = idx(quarterMonths(target)[0]) - idx(quarterMonths(quarterKeyOf(srcMonths[0]))[0]);
    expect(copy.estimateMonths).toEqual(srcMonths.map((mk) => fromIdx(idx(mk) + shift)));

    // Rows copied with fresh ids + same roles.
    const copyRows = s().data.estimateRows.filter((r) => r.projectId === copy.id);
    expect(copyRows).toHaveLength(srcRows.length);
    expect(copyRows.map((r) => r.roleLabel).sort()).toEqual(srcRows.map((r) => r.roleLabel).sort());
    expect(copyRows.every((r) => !srcRowIds.has(r.id))).toBe(true);

    // Cells copied + shifted; identical total FTE, all within the new horizon.
    const copyRowIds = new Set(copyRows.map((r) => r.id));
    const copyCells = s().data.estimates.filter((e) => copyRowIds.has(e.rowId));
    expect(copyCells).toHaveLength(srcCells.length);
    const sumFte = (cells: ReadonlyArray<{ fte: number }>) => cells.reduce((a, c) => a + c.fte, 0);
    expect(sumFte(copyCells)).toBeCloseTo(sumFte(srcCells), 10);
    const horizon = new Set(copy.estimateMonths);
    expect(copyCells.every((c) => horizon.has(c.monthKey))).toBe(true);
  });

  it('leaves the source untouched and appends the copy newest (highest order)', () => {
    const src = s().data.projects[0];
    const beforeCount = s().data.projects.length;
    const maxOrder = Math.max(...s().data.projects.map((p) => p.order));

    const copy = s().duplicateProject(src.id, 'Q1.28')!;

    expect(s().data.projects).toHaveLength(beforeCount + 1);
    expect(copy.order).toBeGreaterThan(maxOrder);
    // Source unchanged.
    const srcAfter = s().data.projects.find((p) => p.id === src.id)!;
    expect(srcAfter.estimateMonths).toEqual(src.estimateMonths);
    expect(srcAfter.woByQuarter).toEqual(src.woByQuarter);
  });
});

describe('setProjectQuarterWO', () => {
  it('decontracts a quarter (sets null => deletes the key), dropping the WO contract value', () => {
    const gateway = s().data.projects.find((p) => p.name === 'Harbour Onboarding')!;
    expect(gateway.woByQuarter['Q3.26']).toBe('SOW-A1');
    expect(computeCost(s().data).sowComputed.get('SOW-A1') ?? 0).toBeGreaterThan(0);

    s().setProjectQuarterWO(gateway.id, 'Q3.26', null);

    const updated = s().data.projects.find((p) => p.id === gateway.id)!;
    expect('Q3.26' in updated.woByQuarter).toBe(false);
    // Now pipeline => SOW-A1 computed value is 0, but the project still has cost (pipeline).
    const cost = computeCost(s().data);
    expect(cost.sowComputed.get('SOW-A1') ?? 0).toBe(0);
    expect(cost.pipelineValue).toBeGreaterThan(0);
  });

  it('contracts a pipeline project into a WO for a quarter', () => {
    const aurora = s().data.projects.find((p) => p.name === 'Fathom Analytics')!;
    expect(aurora.woByQuarter).toEqual({});
    expect(computeCost(s().data).projectCost.get(aurora.id)).toBeGreaterThan(0); // pipeline cost

    s().setProjectQuarterWO(aurora.id, 'Q3.26', 'SOW-B2');

    const updated = s().data.projects.find((p) => p.id === aurora.id)!;
    expect(updated.woByQuarter['Q3.26']).toBe('SOW-B2');
    // Its cost now lands in SOW-B2's contracted total.
    const wo06 = computeCost(s().data).sowByQuarter.get('SOW-B2')?.get('Q3.26') ?? 0;
    expect(wo06).toBeGreaterThan(0);
  });
});

describe('setRowRateOverride', () => {
  it('sets a flat rate override on a row, then clears it back to null', () => {
    const p = s().addProject('temp');
    const row = s().addEstimateRow(p.id, 'Security Engineer', s().data.skillProfiles[5].id);
    expect(s().data.estimateRows.find((r) => r.id === row.id)!.rateOverride).toBeNull();

    s().setRowRateOverride(row.id, 750);
    expect(s().data.estimateRows.find((r) => r.id === row.id)!.rateOverride).toBe(750);

    s().setRowRateOverride(row.id, null);
    expect(s().data.estimateRows.find((r) => r.id === row.id)!.rateOverride).toBeNull();
  });

  it('a contracted-row override bills flat and leaves the auto pool', () => {
    // Contract a fresh project in Q3, give it one Platform Engineer cell, then override its rate.
    const p = s().addProject('override-me');
    s().setProjectQuarterWO(p.id, 'Q3.26', 'SOW-B2');
    const row = s().addEstimateRow(p.id, 'Security Engineer', s().data.skillProfiles[5].id);
    s().setEstimate(row.id, '2026-07', 1);

    const before = computeCost(s().data);
    const autoCost = before.projectCost.get(p.id) ?? 0;
    expect(autoCost).toBeGreaterThan(0);

    s().setRowRateOverride(row.id, 1000);
    const after = computeCost(s().data);
    // 1 FTE x 23 business days (July) x 1000 = 23000 flat.
    expect(after.projectCost.get(p.id)).toBeCloseTo(23000, 6);
    expect(after.projectCost.get(p.id)).not.toBeCloseTo(autoCost, 0);
  });
});

// --- Slice 1: no-op mutations keep the SAME snapshot -------------------------
// A rebuilt array + bumped meta.updatedAt means a new `data` reference, which
// re-renders every subscriber and triggers a full ~124 KB autosave. When a
// mutator changes nothing, it must hand the untouched snapshot straight back.
describe('no-op mutations do not produce a new snapshot', () => {
  it('setEstimate: clearing an absent cell, or re-setting the same FTE', () => {
    const p = s().addProject('noop');
    const row = s().addEstimateRow(p.id, 'Security Engineer', s().data.skillProfiles[5].id);

    const before = s().data;
    s().setEstimate(row.id, '2026-08', 0); // no cell to clear
    expect(s().data).toBe(before);

    s().setEstimate(row.id, '2026-08', 0.75); // a real change
    const set = s().data;
    expect(set).not.toBe(before);

    s().setEstimate(row.id, '2026-08', 0.75); // same value again
    expect(s().data).toBe(set);

    s().setEstimate(row.id, '2026-08', 0.5); // a different value
    expect(s().data).not.toBe(set);
    expect(s().data.estimates.find((e) => e.rowId === row.id)?.fte).toBe(0.5);
  });

  it('setAllocation: clearing an absent cell, or re-setting the same FTE', () => {
    const r = s().addResource({
      name: 'temp',
      area: 'Delivery',
      skillProfileId: s().data.skillProfiles[0].id,
    });

    const before = s().data;
    s().setAllocation(r.id, '2026-09-W1', 0);
    expect(s().data).toBe(before);

    s().setAllocation(r.id, '2026-09-W1', 1);
    const set = s().data;
    expect(set).not.toBe(before);
    s().setAllocation(r.id, '2026-09-W1', 1);
    expect(s().data).toBe(set);
  });

  it('setBusinessDayOverride: clearing an absent month, or re-setting the same count', () => {
    const before = s().data;
    s().setBusinessDayOverride('2026-11', null);
    expect(s().data).toBe(before);

    s().setBusinessDayOverride('2026-11', 19);
    const set = s().data;
    expect(set).not.toBe(before);
    s().setBusinessDayOverride('2026-11', 19);
    expect(s().data).toBe(set);

    s().setBusinessDayOverride('2026-11', null); // a real removal
    expect(s().data).not.toBe(set);
    expect(s().data.businessDayOverrides.some((o) => o.monthKey === '2026-11')).toBe(false);
  });

  it('updateProject: a patch whose every field already holds that value, or an unknown id', () => {
    const project = s().data.projects[0];
    const before = s().data;

    s().updateProject(project.id, { name: project.name, descoped: project.descoped });
    expect(s().data).toBe(before);

    s().updateProject('no-such-project', { name: 'x' });
    expect(s().data).toBe(before);

    const renamed = `${project.name} (renamed)`;
    s().updateProject(project.id, { name: renamed }); // a real change
    expect(s().data).not.toBe(before);
    expect(s().data.projects.find((p) => p.id === project.id)!.name).toBe(renamed);
  });
});
