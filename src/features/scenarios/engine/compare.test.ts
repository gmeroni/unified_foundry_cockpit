import { describe, expect, it } from 'vitest';
import type { AppState } from '@/domain/types';
import { computeCost, skillMonthRollup } from '@/engine';
import { deriveOfficialContract } from '@/derive/contractOfficial';
import { seedState } from '@/state/seed';
import { compareScenario } from './compare';

function setCell(s: AppState, rowId: string, monthKey: string, fte: number): void {
  s.estimates = s.estimates.filter((e) => !(e.rowId === rowId && e.monthKey === monthKey));
  if (fte > 0) s.estimates.push({ rowId, monthKey, fte });
}

describe('compareScenario', () => {
  it('shows no difference between a plan and a copy of it', () => {
    const c = compareScenario(seedState(), seedState());
    const deltas = [
      ...c.quarters.flatMap((q) => [
        q.pricedContracted,
        q.pricedPipeline,
        q.pricedTotal,
        q.officialContracted,
        q.officialNetPipeline,
      ]),
      ...Object.values(c.totals),
      ...c.cells.flatMap((x) => [x.supply, x.demand, x.gap]),
      ...c.projects.flatMap((p) => [p.cost, p.md]),
    ];
    expect(deltas.every((d) => d.delta === 0)).toBe(true);
    expect(c.projects.every((p) => p.status === 'unchanged')).toBe(true);
  });

  it('every figure is the engine output for its own plan', () => {
    const live = seedState();
    const scenario = seedState();
    setCell(scenario, 'row-01', '2026-08', 3);
    scenario.rateConfig = { ...scenario.rateConfig, baselineRate: 950 };
    const c = compareScenario(live, scenario);

    for (const [plan, side] of [
      [live, 'live'],
      [scenario, 'scenario'],
    ] as const) {
      const cost = computeCost(plan);
      const official = deriveOfficialContract(plan, cost);
      for (const q of cost.quarters) {
        const row = c.quarters.find((x) => x.quarterKey === q.quarterKey)!;
        expect(row.pricedContracted[side]).toBe(q.contractedValue);
        expect(row.pricedPipeline[side]).toBe(q.pipelineValue);
        expect(row.officialContracted[side]).toBe(
          official.contractedByQuarter.get(q.quarterKey) ?? 0,
        );
        expect(row.officialNetPipeline[side]).toBe(
          official.netPipelineByQuarter.get(q.quarterKey) ?? 0,
        );
      }
      expect(c.totals.officialContracted[side]).toBe(official.contractedTotal);
      expect(c.totals.officialNetPipeline[side]).toBe(official.netPipelineTotal);
      for (const p of plan.projects) {
        const row = c.projects.find((x) => x.projectId === p.id)!;
        expect(row.cost[side]).toBe(cost.projectCost.get(p.id));
        expect(row.md[side]).toBe(cost.projectMD.get(p.id));
      }
      const rollup = skillMonthRollup(plan, [...c.months]);
      for (const g of rollup.gap) {
        const cell = c.cells.find(
          (x) => x.skillProfileId === g.skillProfileId && x.monthKey === g.monthKey,
        )!;
        expect(cell.supply[side]).toBe(g.supplyFTE);
        expect(cell.demand[side]).toBe(g.demandFTE);
        expect(cell.gap[side]).toBe(g.gap);
      }
    }
  });

  it('deltas are scenario minus live', () => {
    const live = seedState();
    const scenario = seedState();
    setCell(scenario, 'row-01', '2026-08', 3);
    const c = compareScenario(live, scenario);
    for (const d of [c.totals.pricedTotal, ...c.projects.map((p) => p.cost)]) {
      expect(d.delta).toBe(d.scenario - d.live);
    }
    const prj = c.projects.find((p) => p.projectId === 'prj-01')!;
    expect(prj.status).toBe('changed');
    expect(prj.cost.delta).not.toBe(0);
    // The changed project sorts first: largest absolute euro change.
    expect(c.projects[0]!.projectId).toBe('prj-01');
    const sk = live.estimateRows.find((r) => r.id === 'row-01')!.skillProfileId;
    const cell = c.cells.find((x) => x.skillProfileId === sk && x.monthKey === '2026-08')!;
    expect(cell.demand.delta).toBeGreaterThan(0);
    expect(cell.gap.delta).toBe(-cell.demand.delta);
  });

  it('labels added and removed projects, and spans both horizons', () => {
    const live = seedState();
    const scenario = seedState();
    const gone = scenario.projects.at(-1)!.id;
    const rows = new Set(
      scenario.estimateRows.filter((r) => r.projectId === gone).map((r) => r.id),
    );
    scenario.projects = scenario.projects.filter((p) => p.id !== gone);
    scenario.estimateRows = scenario.estimateRows.filter((r) => !rows.has(r.id));
    scenario.estimates = scenario.estimates.filter((e) => !rows.has(e.rowId));
    scenario.projects.push({
      ...scenario.projects[0]!,
      id: 'prj-new',
      name: 'Next year',
      estimateMonths: ['2027-01', '2027-02', '2027-03'],
      woByQuarter: {},
    });
    scenario.estimateRows.push({
      ...scenario.estimateRows[0]!,
      id: 'row-new',
      projectId: 'prj-new',
    });
    setCell(scenario, 'row-new', '2027-02', 1);
    scenario.estimateMonths = [...scenario.estimateMonths, '2027-01', '2027-02', '2027-03'];

    const c = compareScenario(live, scenario);
    expect(c.projects.find((p) => p.projectId === 'prj-new')).toMatchObject({
      status: 'added',
      name: 'Next year',
    });
    expect(c.projects.find((p) => p.projectId === gone)!.status).toBe('removed');
    expect(c.projects.find((p) => p.projectId === gone)!.cost.scenario).toBe(0);
    expect(c.months).toContain('2027-02');
    expect(c.quarters.map((q) => q.quarterKey)).toContain('Q1.27');
    expect(c.quarters.find((q) => q.quarterKey === 'Q1.27')!.pricedTotal.live).toBe(0);
  });

  it('lists every skill either side has', () => {
    const live = seedState();
    const scenario = seedState();
    scenario.skillProfiles = [
      ...scenario.skillProfiles,
      { id: 'sk-new', name: 'New skill', premiumFlex: false, order: 99 },
    ];
    const c = compareScenario(live, scenario);
    expect(c.skills.map((s) => s.skillProfileId)).toContain('sk-new');
    expect(c.cells.length).toBe(c.skills.length * c.months.length);
  });
});
