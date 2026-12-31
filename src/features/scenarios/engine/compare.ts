/**
 * The figures the compare page shows: the live plan and a scenario, side by
 * side, and the difference. docs/design/2026-12-scenarios.md, "Compare".
 *
 * NO FORMULA IS WRITTEN HERE. Every number below is an output of the engine or
 * of an existing derivation, run once on each plan, and the only arithmetic of
 * this file's own is `scenario - live`:
 *
 *   priced cost       src/engine/cost.ts `computeCost` (the FTE x rate figure
 *                     the Quotations cards price): per quarter its contracted
 *                     and pipeline values, per project its cost and man-days
 *   official figures  src/derive/contractOfficial.ts (the Contracting page's
 *                     client-estimate figures): contracted, net pipeline,
 *                     portfolio = contracted + net pipeline (README, Contracting)
 *   FTE               src/engine/gap.ts `skillMonthRollup`: supply, demand and
 *                     gap per skill x month
 *
 * compare.test.ts asserts each figure equals the engine's own number for the
 * plan it came from, so a second implementation would have nowhere to hide.
 *
 * Raw floats, like the engine: rounding is the view's.
 */

import type { AppState, ID, MonthKey } from '@/domain/types';
import { computeCost, orderedQuarters, skillMonthRollup, type CostBreakdown } from '@/engine';
import { deriveOfficialContract, type OfficialContract } from '@/derive/contractOfficial';
import { sameValue } from './plan';

/** One figure on both sides. `delta` is scenario minus live. */
export interface Delta {
  readonly live: number;
  readonly scenario: number;
  readonly delta: number;
}

const delta = (live: number, scenario: number): Delta => ({
  live,
  scenario,
  delta: scenario - live,
});

export interface QuarterCompare {
  readonly quarterKey: string;
  /** Priced cost of cells on a WO this quarter, net of WO credits (`QuarterCost.contractedValue`). */
  readonly pricedContracted: Delta;
  /** Priced cost of cells with no WO this quarter (`QuarterCost.pipelineValue`). */
  readonly pricedPipeline: Delta;
  /** The two above, together. */
  readonly pricedTotal: Delta;
  /** Official contracted value phased to this quarter (`contractedByQuarter`). */
  readonly officialContracted: Delta;
  /** Official net pipeline this quarter (`netPipelineByQuarter`). */
  readonly officialNetPipeline: Delta;
}

export interface TotalsCompare {
  /** Σ priced cost over every quarter: contracted + pipeline. */
  readonly pricedTotal: Delta;
  /** The official contract total, override-aware (`contractedTotal`). */
  readonly officialContracted: Delta;
  readonly officialNetPipeline: Delta;
  /** Contracted + net pipeline: the Contracting page's portfolio total. */
  readonly portfolio: Delta;
}

export interface SkillCompare {
  readonly skillProfileId: ID;
  /** The scenario's name for the skill, else the live plan's. */
  readonly name: string;
}

export interface SkillMonthCompare {
  readonly skillProfileId: ID;
  readonly monthKey: MonthKey;
  readonly supply: Delta;
  readonly demand: Delta;
  readonly gap: Delta;
}

export type ProjectStatus = 'added' | 'removed' | 'changed' | 'unchanged';

export interface ProjectCompare {
  readonly projectId: ID;
  /** The scenario's name, else the live plan's. */
  readonly name: string;
  readonly status: ProjectStatus;
  /** Priced cost, every quarter (`CostBreakdown.projectCost`). */
  readonly cost: Delta;
  /** Man-days, every quarter (`CostBreakdown.projectMD`). */
  readonly md: Delta;
}

export interface ScenarioComparison {
  /** Every quarter either plan spans, chronological. */
  readonly quarters: readonly QuarterCompare[];
  readonly totals: TotalsCompare;
  /** The union of both plans' horizons, chronological. */
  readonly months: readonly MonthKey[];
  /** Every skill either plan has: the scenario's order, then live-only skills. */
  readonly skills: readonly SkillCompare[];
  /** One cell per skill x month, in `skills` x `months` order. */
  readonly cells: readonly SkillMonthCompare[];
  /** Every project either plan has, largest absolute cost change first. */
  readonly projects: readonly ProjectCompare[];
}

/** What a project is, for "did it change": the record, its rows, its cells. */
function projectShape(state: AppState, projectId: ID): unknown {
  const rows = state.estimateRows.filter((r) => r.projectId === projectId);
  const rowIds = new Set(rows.map((r) => r.id));
  const cells = state.estimates
    .filter((e) => rowIds.has(e.rowId) && e.fte > 0)
    .map((e) => `${e.rowId}@${e.monthKey}=${e.fte}`)
    .sort();
  return { project: state.projects.find((p) => p.id === projectId), rows, cells };
}

function priced(cost: CostBreakdown, quarterKey: string) {
  const q = cost.quarters.find((c) => c.quarterKey === quarterKey);
  return { contracted: q?.contractedValue ?? 0, pipeline: q?.pipelineValue ?? 0 };
}

function pricedTotal(cost: CostBreakdown): number {
  let total = 0;
  for (const q of cost.quarters) total += q.contractedValue + q.pipelineValue;
  return total;
}

/** The comparison of a scenario with the live plan. Pure; both plans are read, never written. */
export function compareScenario(live: AppState, scenario: AppState): ScenarioComparison {
  const lc = computeCost(live);
  const sc = computeCost(scenario);
  const lo: OfficialContract = deriveOfficialContract(live, lc);
  const so: OfficialContract = deriveOfficialContract(scenario, sc);

  // --- Euro by quarter -------------------------------------------------------
  const quarterKeys = orderedQuarters([
    ...live.estimateMonths,
    ...scenario.estimateMonths,
    ...live.estimates.map((e) => e.monthKey),
    ...scenario.estimates.map((e) => e.monthKey),
  ]);
  const quarters = quarterKeys.map((quarterKey): QuarterCompare => {
    const l = priced(lc, quarterKey);
    const s = priced(sc, quarterKey);
    return {
      quarterKey,
      pricedContracted: delta(l.contracted, s.contracted),
      pricedPipeline: delta(l.pipeline, s.pipeline),
      pricedTotal: delta(l.contracted + l.pipeline, s.contracted + s.pipeline),
      officialContracted: delta(
        lo.contractedByQuarter.get(quarterKey) ?? 0,
        so.contractedByQuarter.get(quarterKey) ?? 0,
      ),
      officialNetPipeline: delta(
        lo.netPipelineByQuarter.get(quarterKey) ?? 0,
        so.netPipelineByQuarter.get(quarterKey) ?? 0,
      ),
    };
  });

  const totals: TotalsCompare = {
    pricedTotal: delta(pricedTotal(lc), pricedTotal(sc)),
    officialContracted: delta(lo.contractedTotal, so.contractedTotal),
    officialNetPipeline: delta(lo.netPipelineTotal, so.netPipelineTotal),
    portfolio: delta(
      lo.contractedTotal + lo.netPipelineTotal,
      so.contractedTotal + so.netPipelineTotal,
    ),
  };

  // --- FTE by skill x month --------------------------------------------------
  const months = [...new Set([...live.estimateMonths, ...scenario.estimateMonths])].sort();
  const lr = skillMonthRollup(live, months);
  const sr = skillMonthRollup(scenario, months);
  const index = (cells: readonly { skillProfileId: ID; monthKey: MonthKey }[]) =>
    new Map(cells.map((c, i) => [`${c.skillProfileId}@${c.monthKey}`, i]));
  const li = index(lr.gap);
  const si = index(sr.gap);

  const skills: SkillCompare[] = [];
  const seen = new Set<ID>();
  for (const k of [...scenario.skillProfiles].sort((a, b) => a.order - b.order)) {
    skills.push({ skillProfileId: k.id, name: k.name });
    seen.add(k.id);
  }
  for (const k of [...live.skillProfiles].sort((a, b) => a.order - b.order)) {
    if (!seen.has(k.id)) skills.push({ skillProfileId: k.id, name: k.name });
  }

  const cells: SkillMonthCompare[] = [];
  for (const { skillProfileId } of skills) {
    for (const monthKey of months) {
      const key = `${skillProfileId}@${monthKey}`;
      const l = li.get(key);
      const s = si.get(key);
      const lg = l === undefined ? undefined : lr.gap[l];
      const sg = s === undefined ? undefined : sr.gap[s];
      cells.push({
        skillProfileId,
        monthKey,
        supply: delta(lg?.supplyFTE ?? 0, sg?.supplyFTE ?? 0),
        demand: delta(lg?.demandFTE ?? 0, sg?.demandFTE ?? 0),
        gap: delta(lg?.gap ?? 0, sg?.gap ?? 0),
      });
    }
  }

  // --- Per project -----------------------------------------------------------
  const liveIds = new Set(live.projects.map((p) => p.id));
  const scenarioIds = new Set(scenario.projects.map((p) => p.id));
  const ids = [
    ...new Set([...scenario.projects.map((p) => p.id), ...live.projects.map((p) => p.id)]),
  ];
  const nameOf = new Map<ID, string>();
  for (const p of live.projects) nameOf.set(p.id, p.name);
  for (const p of scenario.projects) nameOf.set(p.id, p.name);

  const projects = ids.map((projectId): ProjectCompare => {
    const status: ProjectStatus = !liveIds.has(projectId)
      ? 'added'
      : !scenarioIds.has(projectId)
        ? 'removed'
        : sameValue(projectShape(live, projectId), projectShape(scenario, projectId))
          ? 'unchanged'
          : 'changed';
    return {
      projectId,
      name: nameOf.get(projectId) ?? '',
      status,
      cost: delta(lc.projectCost.get(projectId) ?? 0, sc.projectCost.get(projectId) ?? 0),
      md: delta(lc.projectMD.get(projectId) ?? 0, sc.projectMD.get(projectId) ?? 0),
    };
  });
  // Largest absolute euro change first; ties keep the scenario's order. A
  // project whose cost moved because another crossed the baseline budget is
  // `unchanged` in shape and still listed with its delta: that is the tiering,
  // and hiding it would hide why the total moved.
  const position = new Map(ids.map((id, i) => [id, i]));
  projects.sort(
    (a, b) =>
      Math.abs(b.cost.delta) - Math.abs(a.cost.delta) ||
      position.get(a.projectId)! - position.get(b.projectId)!,
  );

  return { quarters, totals, months, skills, cells, projects };
}
