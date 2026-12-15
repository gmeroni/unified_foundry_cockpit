import { beforeEach, describe, expect, it } from 'vitest';
import { computeCost, quarterKeyOf, quarterMonths } from '@/engine';
// parseWeekKey is deliberately off the engine barrel (see its header). Deriving a
// cell's quarter is the inverse of weekKey, and re-slicing the string here would
// be a second implementation of it — the capacity slice reaches into ./time for
// exactly this, and so does its test.
import { parseWeekKey } from '@/engine/time';
import { useStore } from './store';

const s = () => useStore.getState();

/** The quarter a weekly cell belongs to — the derivation the store guards with. */
const quarterOfWeek = (weekKey: string) => quarterKeyOf(parseWeekKey(weekKey).monthKey);

/** One person's weekly cells in ONE quarter, in snapshot order. */
const cellsIn = (resourceId: string, quarterKey: string) =>
  s().data.allocations.filter(
    (a) => a.resourceId === resourceId && quarterOfWeek(a.weekKey) === quarterKey,
  );

/** Every quarter one person is on the roster of, in snapshot order. */
const quartersOf = (resourceId: string) =>
  s()
    .data.resourceQuarters.filter((m) => m.resourceId === resourceId)
    .map((m) => m.quarterKey);

beforeEach(() => {
  s().resetToSeed();
});

describe('setAllocation', () => {
  it('upserts a cell, then removes it when set to 0', () => {
    const r = s().addResource({
      name: 'temp',
      area: 'Delivery',
      skillProfileId: s().data.skillProfiles[0].id,
      // The cells below are July — Q3.26 — and setAllocation refuses a week whose
      // quarter holds no membership, so the staffed quarter has to match.
      quarterKey: 'Q3.26',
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
  // This test used to be the ONLY removal test, and it read as though dropping
  // every cell a person has were the only removal there is. That is `removeResource`
  // — they left the engagement — and it is now stated as such: every quarter, on
  // purpose. Taking someone off ONE quarter is a different mutator with a
  // different blast radius, and it is tested in 'roster membership is per-quarter'.
  it('removeResource drops the person, every membership and every quarter’s cells', () => {
    const resource = s().data.resources.find((r) => r.name === 'Ada Whitfield')!;
    // Staffed in two quarters, so "every" is actually exercised.
    s().addExistingResourceToQuarter(resource.id, 'Q4.26');
    s().setAllocation(resource.id, '2026-10-W1', 1);
    expect(cellsIn(resource.id, 'Q3.26').length).toBeGreaterThan(0);
    expect(cellsIn(resource.id, 'Q4.26')).toHaveLength(1);

    s().removeResource(resource.id);

    expect(s().data.resources.some((r) => r.id === resource.id)).toBe(false);
    expect(s().data.allocations.some((a) => a.resourceId === resource.id)).toBe(false);
    expect(quartersOf(resource.id)).toEqual([]);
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

// --- The roster's quarter dimension -----------------------------------------
// `resourceQuarters` is what makes "staffed in Q4.26" a fact of its own. Before
// it, the roster had no quarter at all: the allocation filter behind a removal
// was `a.resourceId !== id`, with no week component, so taking someone off
// Q4.26's roster deleted their Q3.26 weekly capacity too. The weekly cells were
// always quarter-safe (`weekKey` carries the month); the roster was not.
describe('roster membership is per-quarter', () => {
  /** A seeded person: on Q3.26 only, with 11 weekly cells there. */
  const seeded = () => s().data.resources.find((r) => r.name === 'Ada Whitfield')!;
  const profile = () => s().data.skillProfiles[0].id;

  it('THE REGRESSION: removing someone from Q4.26 leaves Q3.26’s cells byte-identical', () => {
    const r = seeded();
    // One cell off the seed's uniform 1.0, so "unchanged" has to mean the FTE
    // survived — not merely that a row with the right key is still there.
    s().setAllocation(r.id, '2026-07-W2', 0.25);

    s().addExistingResourceToQuarter(r.id, 'Q4.26');
    s().setAllocation(r.id, '2026-10-W1', 1);
    s().setAllocation(r.id, '2026-11-W3', 0.5);

    const q3Before = cellsIn(r.id, 'Q3.26');
    expect(q3Before).toHaveLength(11);
    expect(cellsIn(r.id, 'Q4.26')).toHaveLength(2);

    s().removeResourceFromQuarter(r.id, 'Q4.26');

    // The whole point: same rows, same order, same numbers. Under the old
    // quarter-blind filter this array came back EMPTY — 11 weeks of Q3 capacity
    // deleted by an edit made while looking at Q4.
    expect(cellsIn(r.id, 'Q3.26')).toEqual(q3Before);
    expect(cellsIn(r.id, 'Q3.26').map((a) => a.fte)).toEqual(q3Before.map((a) => a.fte));
    expect(cellsIn(r.id, 'Q3.26').find((a) => a.weekKey === '2026-07-W2')!.fte).toBe(0.25);

    // Q4.26 is what went: its cells and its membership, and nothing else.
    expect(cellsIn(r.id, 'Q4.26')).toEqual([]);
    expect(quartersOf(r.id)).toEqual(['Q3.26']);
    expect(s().data.resources.some((x) => x.id === r.id)).toBe(true);
  });

  it('addResource staffs the given quarter only — a Q4.26 hire is not on Q3.26', () => {
    const r = s().addResource({
      name: 'q4-hire',
      area: 'Delivery',
      skillProfileId: profile(),
      quarterKey: 'Q4.26',
    });

    expect(quartersOf(r.id)).toEqual(['Q4.26']);
    expect(
      s().data.resourceQuarters.some((m) => m.resourceId === r.id && m.quarterKey === 'Q3.26'),
    ).toBe(false);
    // The person and the membership arrive together — one mutator, one snapshot.
    expect(s().data.resources.some((x) => x.id === r.id)).toBe(true);
  });

  it('removeResourceFromQuarter on the LAST quarter garbage-collects the person, memberships and cells', () => {
    const r = s().addResource({
      name: 'one-quarter-only',
      area: 'Delivery',
      skillProfileId: profile(),
      quarterKey: 'Q4.26',
    });
    s().setAllocation(r.id, '2026-10-W1', 1);
    s().setAllocation(r.id, '2026-12-W4', 0.5);
    expect(cellsIn(r.id, 'Q4.26')).toHaveLength(2);

    s().removeResourceFromQuarter(r.id, 'Q4.26');

    expect(s().data.resources.some((x) => x.id === r.id)).toBe(false);
    // A membership row that outlives its Resource is not a cosmetic leak: it is a
    // foreign-key violation on the next save —
    // `resource_quarter.resource_id REFERENCES resource(id)` — i.e. a 400 that
    // loses the edit. Same for a surviving cell.
    expect(quartersOf(r.id)).toEqual([]);
    expect(s().data.allocations.some((a) => a.resourceId === r.id)).toBe(false);
  });

  it('removeResourceFromQuarter for a quarter the person is not on keeps the SAME snapshot', () => {
    const r = seeded(); // Q3.26 only
    const before = s().data;

    s().removeResourceFromQuarter(r.id, 'Q4.26');

    expect(s().data).toBe(before);
    expect(quartersOf(r.id)).toEqual(['Q3.26']);
  });

  it('addExistingResourceToQuarter mints no second Resource, and is idempotent', () => {
    const r = seeded();
    const count = s().data.resources.length;

    s().addExistingResourceToQuarter(r.id, 'Q4.26');

    // Re-staffing someone next quarter must not fork them into two people, which
    // is what `addResource` would do — it always mints an id.
    expect(s().data.resources).toHaveLength(count);
    expect(
      s()
        .data.resources.filter((x) => x.name === r.name)
        .map((x) => x.id),
    ).toEqual([r.id]);
    expect(quartersOf(r.id)).toEqual(['Q3.26', 'Q4.26']);

    const staffed = s().data;
    s().addExistingResourceToQuarter(r.id, 'Q4.26');
    expect(s().data).toBe(staffed);
  });

  it('setAllocation refuses a cell whose quarter holds no membership', () => {
    const r = seeded(); // Q3.26 only
    const before = s().data;

    s().setAllocation(r.id, '2026-10-W1', 1); // Q4.26

    expect(s().data).toBe(before);
    expect(
      s().data.allocations.some((a) => a.resourceId === r.id && a.weekKey === '2026-10-W1'),
    ).toBe(false);

    // It was the MEMBERSHIP that was missing, not the week: staff Q4.26 and the
    // identical call lands.
    s().addExistingResourceToQuarter(r.id, 'Q4.26');
    s().setAllocation(r.id, '2026-10-W1', 1);
    expect(cellsIn(r.id, 'Q4.26')).toEqual([{ resourceId: r.id, weekKey: '2026-10-W1', fte: 1 }]);
  });

  it('copyRosterFromQuarter copies the roster AND its cells, mapping months positionally', () => {
    const roster = s().data.resourceQuarters.filter((m) => m.quarterKey === 'Q3.26');
    const sourceCells = s().data.allocations.filter((a) => quarterOfWeek(a.weekKey) === 'Q3.26');
    const r = seeded();
    const august = cellsIn(r.id, 'Q3.26').find((a) => a.weekKey === '2026-08-W2')!;
    expect(august.fte).toBe(1);

    const counts = s().copyRosterFromQuarter('Q3.26', 'Q4.26');

    expect(counts).toEqual({ resources: roster.length, cells: sourceCells.length });
    expect(s().data.resourceQuarters.filter((m) => m.quarterKey === 'Q4.26')).toHaveLength(
      roster.length,
    );

    // Positional, not a calendar shift: the SECOND month of the source quarter
    // becomes the SECOND month of the target, carrying the week index across.
    expect(quarterMonths('Q3.26')[1]).toBe('2026-08');
    expect(quarterMonths('Q4.26')[1]).toBe('2026-11');
    expect(cellsIn(r.id, 'Q4.26').find((a) => a.weekKey === '2026-11-W2')?.fte).toBe(august.fte);
    expect(cellsIn(r.id, 'Q4.26')).toHaveLength(cellsIn(r.id, 'Q3.26').length);

    // Copy, not move: the source quarter is untouched.
    expect(s().data.allocations.filter((a) => quarterOfWeek(a.weekKey) === 'Q3.26')).toEqual(
      sourceCells,
    );
    expect(s().data.resourceQuarters.filter((m) => m.quarterKey === 'Q3.26')).toEqual(roster);
  });

  it('copyRosterFromQuarter skips anyone already on the target and leaves their cells alone', () => {
    const staying = s().data.resources.find((r) => r.name === 'Bruno Castellan')!;
    s().addExistingResourceToQuarter(staying.id, 'Q4.26');
    s().setAllocation(staying.id, '2026-10-W1', 0.25);

    const roster = s().data.resourceQuarters.filter((m) => m.quarterKey === 'Q3.26');
    const sourceCells = s().data.allocations.filter((a) => quarterOfWeek(a.weekKey) === 'Q3.26');
    const skipped = cellsIn(staying.id, 'Q3.26');
    expect(skipped.length).toBeGreaterThan(0);

    const counts = s().copyRosterFromQuarter('Q3.26', 'Q4.26');

    expect(counts).toEqual({
      resources: roster.length - 1,
      cells: sourceCells.length - skipped.length,
    });
    // No duplicate membership row, and the Q4 cell they already had is still the
    // only one they have — a copy that overwrote it would silently discard an edit.
    expect(quartersOf(staying.id)).toEqual(['Q3.26', 'Q4.26']);
    expect(cellsIn(staying.id, 'Q4.26')).toEqual([
      { resourceId: staying.id, weekKey: '2026-10-W1', fte: 0.25 },
    ]);
  });

  it('copyRosterFromQuarter is a no-op onto itself, and from an empty quarter', () => {
    const before = s().data;

    expect(s().copyRosterFromQuarter('Q3.26', 'Q3.26')).toEqual({ resources: 0, cells: 0 });
    expect(s().data).toBe(before);

    // Nothing to move: same no-op discipline, same untouched snapshot.
    expect(s().copyRosterFromQuarter('Q1.27', 'Q4.26')).toEqual({ resources: 0, cells: 0 });
    expect(s().data).toBe(before);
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

    // Defaults: same name (no tranche suffix), split off, every quarter
    // pipeline, active, no credit.
    expect(copy.name).toBe(src.name);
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

describe('reorderEstimateRows', () => {
  const orderOf = (projectId: string) =>
    s()
      .data.estimateRows.filter((r) => r.projectId === projectId)
      .sort((a, b) => a.order - b.order)
      .map((r) => r.roleLabel);

  it("rewrites one project's row order and leaves every other project's alone", () => {
    const skill = s().data.skillProfiles[0]!.id;
    const p = s().addProject('reorder-me');
    const a = s().addEstimateRow(p.id, 'A', skill);
    const b = s().addEstimateRow(p.id, 'B', skill);
    const c = s().addEstimateRow(p.id, 'C', skill);
    const others = s()
      .data.estimateRows.filter((r) => r.projectId !== p.id)
      .map((r) => [r.id, r.order]);

    s().reorderEstimateRows(p.id, [c.id, a.id, b.id]);

    expect(orderOf(p.id)).toEqual(['C', 'A', 'B']);
    expect(
      s()
        .data.estimateRows.filter((r) => r.projectId !== p.id)
        .map((r) => [r.id, r.order]),
    ).toEqual(others);
  });

  it('is a no-op (same data identity) when nothing moves', () => {
    const skill = s().data.skillProfiles[0]!.id;
    const p = s().addProject('still');
    const a = s().addEstimateRow(p.id, 'A', skill);
    const b = s().addEstimateRow(p.id, 'B', skill);
    s().reorderEstimateRows(p.id, [a.id, b.id]);
    const before = s().data;
    s().reorderEstimateRows(p.id, [a.id, b.id]);
    expect(s().data).toBe(before);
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
      quarterKey: 'Q3.26', // the September cells below live there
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

describe('addProject', () => {
  it('starts on the quarter passed in, not on the default capacity quarter', () => {
    const created = s().addProject('Q4 thing', 'Q4.26');
    expect(created.estimateMonths).toEqual(['2026-10', '2026-11', '2026-12']);
    // Not the default period, which is what it used to be unconditionally.
    expect(created.estimateMonths).not.toEqual(s().data.period.months);
  });

  it('falls back to the capacity quarter when no quarter is given', () => {
    const created = s().addProject('Whenever');
    expect(created.estimateMonths).toEqual(s().data.period.months);
  });

  it('falls back rather than throwing on a quarter key it cannot parse', () => {
    // `quarterMonths` throws on a bad key, and losing the project you were
    // creating is a worse outcome than starting on the default quarter.
    const created = s().addProject('Bad key', 'not-a-quarter');
    expect(created.estimateMonths).toEqual(s().data.period.months);
  });

  it('creates the project live, and grows the global horizon to its quarter', () => {
    const created = s().addProject('Q1 thing', 'Q1.28');
    expect(created.archived).toBe(false);
    expect(s().data.estimateMonths).toEqual(expect.arrayContaining(['2028-01', '2028-03']));
  });
});

describe('shiftProjectHorizon', () => {
  /** A seeded project that actually carries estimate cells. */
  const projectWithCells = () =>
    s().data.projects.find((p) => s().data.estimateRows.some((r) => r.projectId === p.id))!;

  const cellsOf = (projectId: string) => {
    const rowIds = new Set(
      s()
        .data.estimateRows.filter((r) => r.projectId === projectId)
        .map((r) => r.id),
    );
    return s().data.estimates.filter((e) => rowIds.has(e.rowId));
  };

  it('moves the horizon and every cell by the same offset, keeping the FTE', () => {
    const src = projectWithCells();
    const before = [...src.estimateMonths].sort();
    const cellsBefore = cellsOf(src.id).map((e) => ({ ...e }));

    // Sep -> Jan is the case this exists for: four months, across a year end.
    const first = s().shiftProjectHorizon(src.id, 4);

    const after = s().data.projects.find((p) => p.id === src.id)!;
    expect(first).toBe(after.estimateMonths[0]);
    expect(after.estimateMonths).toHaveLength(before.length);

    const idx = (mk: string) => {
      const [y, m] = mk.split('-').map(Number);
      return y * 12 + (m - 1);
    };
    after.estimateMonths.forEach((mk, i) => expect(idx(mk) - idx(before[i])).toBe(4));

    // Same cells, same FTE, each four months later — the allocation shape is
    // exactly what must survive a shift.
    const cellsAfter = cellsOf(src.id);
    expect(cellsAfter).toHaveLength(cellsBefore.length);
    for (const b of cellsBefore) {
      const a = cellsAfter.find(
        (c) => c.rowId === b.rowId && idx(c.monthKey) === idx(b.monthKey) + 4,
      );
      expect(a?.fte).toBe(b.fte);
    }
  });

  it('shifts backwards too, across a year boundary', () => {
    const src = projectWithCells();
    const before = [...src.estimateMonths].sort();
    s().shiftProjectHorizon(src.id, -9);
    const after = s().data.projects.find((p) => p.id === src.id)!;
    const idx = (mk: string) => {
      const [y, m] = mk.split('-').map(Number);
      return y * 12 + (m - 1);
    };
    after.estimateMonths.forEach((mk, i) => expect(idx(mk) - idx(before[i])).toBe(-9));
  });

  it('leaves the Work Order assignment and the created date alone', () => {
    // The WO is a commercial fact and createdAt picks the rate era. Neither is
    // a consequence of the schedule, so neither moves. See the action's header.
    const src = s().data.projects.find((p) => Object.keys(p.woByQuarter).length > 0)!;
    const wo = { ...src.woByQuarter };
    const createdAt = src.createdAt;

    s().shiftProjectHorizon(src.id, 6);

    const after = s().data.projects.find((p) => p.id === src.id)!;
    expect(after.woByQuarter).toEqual(wo);
    expect(after.createdAt).toBe(createdAt);
  });

  it('is a no-op for a zero delta, an unknown project, and returns null', () => {
    const src = projectWithCells();
    const snapshot = s().data;
    expect(s().shiftProjectHorizon(src.id, 0)).toBeNull();
    expect(s().shiftProjectHorizon('no-such-project', 3)).toBeNull();
    expect(s().data).toBe(snapshot); // same reference: nothing was written
  });

  it('leaves every other project’s cells where they were', () => {
    const src = projectWithCells();
    const other = s().data.projects.find((p) => p.id !== src.id && cellsOf(p.id).length > 0)!;
    const otherBefore = cellsOf(other.id)
      .map((e) => `${e.rowId}|${e.monthKey}|${e.fte}`)
      .sort();

    s().shiftProjectHorizon(src.id, 5);

    const otherAfter = cellsOf(other.id)
      .map((e) => `${e.rowId}|${e.monthKey}|${e.fte}`)
      .sort();
    expect(otherAfter).toEqual(otherBefore);
  });
});

describe('setProjectArchived', () => {
  it('archives and un-archives, restoring the project exactly', () => {
    const src = s().data.projects[0];
    const before = { ...src };

    s().setProjectArchived(src.id, true);
    expect(s().data.projects.find((p) => p.id === src.id)!.archived).toBe(true);

    s().setProjectArchived(src.id, false);
    // Un-archiving is exact because archiving changed nothing else.
    expect(s().data.projects.find((p) => p.id === src.id)).toEqual(before);
  });

  it('drops the archived project out of the global estimate horizon', () => {
    // A project whose horizon reaches a month no live project shares, so
    // archiving it must visibly shrink the union the quarter picker reads.
    const created = s().addProject('Far future', 'Q1.28');
    expect(s().data.estimateMonths).toContain('2028-01');

    s().setProjectArchived(created.id, true);
    expect(s().data.estimateMonths).not.toContain('2028-01');

    s().setProjectArchived(created.id, false);
    expect(s().data.estimateMonths).toContain('2028-01');
  });

  it('is a no-op when the flag already holds that value', () => {
    const src = s().data.projects[0];
    const snapshot = s().data;
    s().setProjectArchived(src.id, false);
    expect(s().data).toBe(snapshot);
  });
});

describe('setManualOrder', () => {
  const ranks = () => s().data.projects.map((p) => [p.id, p.manualRank]);

  it('ranks every project by its position in the list it is given', () => {
    const ids = s().data.projects.map((p) => p.id);
    const reversed = [...ids].reverse();
    s().setManualOrder(reversed);
    for (const p of s().data.projects) {
      expect(p.manualRank).toBe(reversed.indexOf(p.id));
    }
  });

  it('NEVER touches `order`, and the cost is identical to the cent', () => {
    // `order` is the cost engine's baseline-cutoff walk; a display order
    // written there reprices projects the user never touched.
    const before = s().data;
    const orderBefore = before.projects.map((p) => [p.id, p.order]);
    const costBefore = computeCost(before);

    s().setManualOrder(before.projects.map((p) => p.id).reverse());

    const after = s().data;
    expect(after.projects.map((p) => [p.id, p.order])).toEqual(orderBefore);
    const costAfter = computeCost(after);
    expect([...costAfter.projectCost]).toEqual([...costBefore.projectCost]);
    expect([...costAfter.projectTierByQuarter]).toEqual([...costBefore.projectTierByQuarter]);
    expect(costAfter.contractedValue).toBe(costBefore.contractedValue);
    expect(costAfter.pipelineValue).toBe(costBefore.pipelineValue);
  });

  it('ranks projects the list does not name AFTER it, keeping their relative order', () => {
    const [a, b, c, d] = s().data.projects.map((p) => p.id);
    s().setManualOrder([a!, b!, c!, d!]);
    // A partial list: only d and a. The rest follow, b before c as they were.
    s().setManualOrder([d!, a!]);
    const byRank = [...s().data.projects]
      .sort((x, y) => x.manualRank! - y.manualRank!)
      .map((p) => p.id);
    expect(byRank.slice(0, 4)).toEqual([d, a, b, c]);
    expect(new Set(s().data.projects.map((p) => p.manualRank)).size).toBe(s().data.projects.length);
  });

  it('is a no-op, same snapshot, when no rank changes', () => {
    const ids = s().data.projects.map((p) => p.id);
    s().setManualOrder(ids);
    const snapshot = s().data;
    s().setManualOrder(ids);
    expect(s().data).toBe(snapshot);
  });

  it('leaves new and duplicated projects unranked', () => {
    s().setManualOrder(s().data.projects.map((p) => p.id));
    const added = s().addProject('Fresh', 'Q3.26');
    const copy = s().duplicateProject(s().data.projects[0]!.id, 'Q3.26')!;
    expect(s().data.projects.find((p) => p.id === added.id)!.manualRank).toBeNull();
    expect(s().data.projects.find((p) => p.id === copy.id)!.manualRank).toBeNull();
    expect(ranks().filter(([, r]) => r === null)).toHaveLength(2);
  });
});

describe('updateSow — owner and term', () => {
  const sowOf = (code: string) => s().data.sows.find((w) => w.code === code)!;
  const code = () => s().data.sows[0]!.code;

  it('sets each field, and clears it with null (or a blank owner) by REMOVING the key', () => {
    const c = code();
    s().updateSow(c, {
      owner: '  Noor Halvorsen  ',
      startDate: '2026-02-01',
      endDate: '2026-08-31',
    });
    expect(sowOf(c)).toMatchObject({
      owner: 'Noor Halvorsen',
      startDate: '2026-02-01',
      endDate: '2026-08-31',
    });

    s().updateSow(c, { owner: '   ' });
    expect('owner' in sowOf(c)).toBe(false);
    s().updateSow(c, { startDate: null });
    expect('startDate' in sowOf(c)).toBe(false);
    s().updateSow(c, { endDate: null });
    expect('endDate' in sowOf(c)).toBe(false);
  });

  it('refuses an end before the start, a bad date and an over-long owner, as no-ops', () => {
    const c = code();
    s().updateSow(c, { startDate: '2026-05-01', endDate: '2026-05-01' });
    const before = s().data;
    s().updateSow(c, { endDate: '2026-04-30' });
    expect(s().data).toBe(before);
    s().updateSow(c, { startDate: '2026-05-02' });
    expect(s().data).toBe(before);
    s().updateSow(c, { startDate: '2026-02-30' });
    expect(s().data).toBe(before);
    s().updateSow(c, { owner: 'x'.repeat(500) });
    expect(s().data).toBe(before);
    // Moving both ends in one patch is judged against the patched start.
    s().updateSow(c, { startDate: '2026-03-01', endDate: '2026-03-31' });
    expect(sowOf(c)).toMatchObject({ startDate: '2026-03-01', endDate: '2026-03-31' });
  });

  it('returns the same state for a patch that changes nothing', () => {
    const c = code();
    s().updateSow(c, { owner: 'Noor Halvorsen' });
    const before = s().data;
    s().updateSow(c, { owner: 'Noor Halvorsen' });
    expect(s().data).toBe(before);
  });

  it('moves no euro: cost, tiers and the contract figures are identical', () => {
    const costBefore = computeCost(s().data);
    for (const w of s().data.sows) {
      s().updateSow(w.code, {
        owner: 'Noor Halvorsen',
        startDate: '2020-01-01',
        endDate: '2020-12-31',
      });
    }
    const costAfter = computeCost(s().data);
    expect([...costAfter.projectCost]).toEqual([...costBefore.projectCost]);
    expect([...costAfter.projectTierByQuarter]).toEqual([...costBefore.projectTierByQuarter]);
    expect(costAfter.sowEffective).toEqual(costBefore.sowEffective);
    expect(costAfter.contractedValue).toBe(costBefore.contractedValue);
    expect(costAfter.pipelineValue).toBe(costBefore.pipelineValue);
  });
});

describe('removeSow / addSow — never a snapshot the next save would 400', () => {
  // `project_wo.sow_code` and `project.credit_wo` REFERENCE `sow(code)`, and
  // `sow.code` is the primary key: each refusal below is a snapshot Postgres
  // would refuse on the next save, and on every save after it.
  const referenced = () => {
    const code = s().data.projects.flatMap((p) => Object.values(p.woByQuarter))[0];
    if (!code) throw new Error('the seed contracts no project to a Work Order');
    return code;
  };

  it('refuses to remove a Work Order a project is contracted to, naming the projects', () => {
    const code = referenced();
    const before = s().data;
    const result = s().removeSow(code);
    expect(result.ok).toBe(false);
    expect(result.references?.length).toBeGreaterThan(0);
    expect(s().data).toBe(before);
  });

  it('refuses while only an ARCHIVED project or a descoped CREDIT names it', () => {
    const code = s().addSow('WO-ONLY-HIDDEN')!.code;
    const [first, second] = s().data.projects;
    s().setProjectQuarterWO(first!.id, 'Q3.26', code);
    s().updateProject(first!.id, { archived: true });
    expect(s().removeSow(code).ok).toBe(false);

    s().setProjectQuarterWO(first!.id, 'Q3.26', null);
    s().updateProject(second!.id, { creditWo: code });
    expect(s().removeSow(code)).toMatchObject({
      ok: false,
      references: [{ projectId: second!.id, credit: true, quarters: [] }],
    });
  });

  it('removes a Work Order nothing names', () => {
    const code = s().addSow('WO-UNUSED')!.code;
    expect(s().removeSow(code)).toEqual({ ok: true });
    expect(s().data.sows.some((w) => w.code === code)).toBe(false);
  });

  it('refuses a duplicate or blank code on add', () => {
    const existing = s().data.sows[0]!.code;
    const before = s().data;
    expect(s().addSow(existing)).toBeNull();
    expect(s().addSow('   ')).toBeNull();
    expect(s().data).toBe(before);
  });
});

describe('project-name masterdata', () => {
  const names = () => s().data.projectNames.map((n) => n.name);

  it('adds a name normalised, and refuses an empty one or a duplicate ignoring case', () => {
    const added = s().addProjectName('  Upload   Hub ');
    expect(added).toMatchObject({ ok: true, entry: { name: 'Upload Hub' } });
    expect(names()).toContain('Upload Hub');

    const empty = s().addProjectName('   ');
    expect(empty).toMatchObject({ ok: false, reason: 'empty' });
    const dup = s().addProjectName('upload HUB');
    expect(dup).toMatchObject({ ok: false, reason: 'duplicate', existing: { name: 'Upload Hub' } });
    expect(names().filter((x) => x.toLowerCase() === 'upload hub')).toHaveLength(1);
  });

  it('adds several in one snapshot, refusing repeats within the batch', () => {
    const count = s().data.projectNames.length;
    const result = s().addProjectNames(['Ledger Sync', 'ledger sync', '', 'Atlas Consolidation']);
    expect(result.added.map((n) => n.name)).toEqual(['Ledger Sync']);
    expect(result.refused).toBe(3);
    expect(s().data.projectNames).toHaveLength(count + 1);
  });

  it('renames a name AND every project using it, and returns the count', () => {
    const entry = s().data.projectNames.find((n) => n.name === 'Atlas Consolidation')!;
    const project = s().data.projects.find((p) => p.name === 'Atlas Consolidation')!;
    const twin = s().duplicateProject(project.id, 'Q4.26')!;
    expect(twin.name).toBe('Atlas Consolidation');

    const result = s().renameProjectName(entry.id, 'Atlas Platform');
    expect(result).toEqual({ ok: true, renamed: 2 });
    expect(names()).toContain('Atlas Platform');
    expect(s().data.projects.filter((p) => p.name === 'Atlas Platform')).toHaveLength(2);
    expect(s().data.projects.some((p) => p.name === 'Atlas Consolidation')).toBe(false);
  });

  it('refuses a rename onto another name ignoring case, but allows a change of case alone', () => {
    const entry = s().data.projectNames.find((n) => n.name === 'Beacon Rollout')!;
    expect(s().renameProjectName(entry.id, 'cinder migration')).toMatchObject({
      ok: false,
      reason: 'duplicate',
    });
    expect(s().renameProjectName(entry.id, 'Beacon ROLLOUT')).toEqual({ ok: true, renamed: 1 });
    expect(s().data.projects.some((p) => p.name === 'Beacon ROLLOUT')).toBe(true);
  });

  it('hands back the same state for a rename that changes nothing', () => {
    const entry = s().data.projectNames[0]!;
    const before = s().data;
    expect(s().renameProjectName(entry.id, ` ${entry.name} `)).toEqual({ ok: true, renamed: 0 });
    expect(s().data).toBe(before);
  });

  it('removes a name and leaves the projects using it as they are', () => {
    const entry = s().data.projectNames.find((n) => n.name === 'Delta Reporting')!;
    s().removeProjectName(entry.id);
    expect(names()).not.toContain('Delta Reporting');
    expect(s().data.projects.some((p) => p.name === 'Delta Reporting')).toBe(true);
  });
});
