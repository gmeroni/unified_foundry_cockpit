// The cost model: tiered, order-INDEPENDENT proportional pricing, computed
// PER CALENDAR QUARTER. COSTING IS UNIFORM — whether a cell is contracted (its
// project has a WO in woByQuarter[q]) or pipeline (no WO) does NOT change how it
// is priced; both share the quarter's 420-MD baseline pool. Contracted vs
// pipeline only decides WHERE the resulting cost is attributed (a WO bucket vs
// the pipeline bucket).
//
// The only pricing distinction is auto vs override:
//   - auto     (row.rateOverride === null) — enters the quarter's baseline pool.
//               Within the pool every man-day is split baseline/flex by the SAME
//               fraction f_q = min(1, baselineThresholdMD / pooledMD_q), so the
//               result is order-independent. Each quarter has its OWN 420-MD pool.
//   - override (a flat €/day rate) — bills FLAT (md * rateOverride); NOT in the pool.
//
// Baseline slice bills baselineRate; flex slice bills flexPremiumRate for
// premium-flex skills, else flexSimpleRate.
//
// `descoped` projects are excluded from cost entirely (cost 0), but their MD still
// counts in projectMD for display. Each cell's cost is attributed to its WO
// (woByQuarter[q]) when contracted, else to pipelineByQuarter.

import type { AppState, BusinessDayOverride, ID, MonthKey } from '../domain/types';
import { businessDaysInMonth, orderedQuarters, quarterKeyOf } from './time';

export interface SowEffective {
  code: string;
  computed: number;
  override: number | null;
  effective: number; // override ?? computed
}

/** Per-calendar-quarter contract rollup. */
export interface QuarterCost {
  quarterKey: string; // 'Q3.26'
  pooledMD: number; // Σ md of ALL auto cells (contracted + pipeline) — the baseline pool
  baselineFraction: number; // f_q over pooledMD
  baselineValue: number;
  flexValue: number;
  contractedValue: number; // Σ cost of cells with a WO this quarter (pooled + override)
  pipelineValue: number; // Σ cost of cells without a WO this quarter (pooled + override)
}

export interface CostBreakdown {
  quarters: QuarterCost[]; // one per quarter spanned by the estimate horizon, chronological
  contractedValue: number; // Σ sowEffective (contract total, override-aware)
  pipelineValue: number; // Σ pipeline (total across quarters)
  totalContractValue: number; // === contractedValue (kept name for existing consumers: KPIs/Contract)
  projectCost: Map<ID, number>; // EVERY project: contracted + pipeline total
  projectMD: Map<ID, number>; // EVERY project: Σ cellMD (incl. descoped)
  projectCostByQuarter: Map<ID, Map<string, number>>; // EVERY project × quarter
  sowComputed: Map<string, number>; // contracted per WO, total across quarters
  sowByQuarter: Map<string, Map<string, number>>; // contracted per WO × quarter
  sowEffective: SowEffective[]; // per state.sows, computed vs override (contracted)
  pipelineByQuarter: Map<string, number>; // pipeline total per quarter
  baselineValue: number; // Σ over quarters
  flexValue: number; // Σ over quarters
}

/** Man-days for a cell = fte x business-days-in-month (override-aware). */
export function cellMD(fte: number, month: MonthKey, overrides: BusinessDayOverride[]): number {
  return fte * businessDaysInMonth(month, overrides);
}

export function computeCost(state: AppState): CostBreakdown {
  const { rateConfig, businessDayOverrides } = state;

  const projectById = new Map(state.projects.map((p) => [p.id, p]));
  const rowById = new Map(state.estimateRows.map((r) => [r.id, r]));
  const skillById = new Map(state.skillProfiles.map((s) => [s.id, s]));

  const flexRateFor = (premiumFlex: boolean): number =>
    premiumFlex ? rateConfig.flexPremiumRate : rateConfig.flexSimpleRate;

  // Quarters span the estimate horizon plus any quarter an estimate actually
  // falls in (defensive against stray cells outside the horizon).
  const quarterKeys = orderedQuarters([
    ...state.estimateMonths,
    ...state.estimates.map((e) => e.monthKey),
  ]);

  // Every project gets 0-filled totals + per-quarter map, even with no cells.
  const projectCost = new Map<ID, number>();
  const projectMD = new Map<ID, number>();
  const projectCostByQuarter = new Map<ID, Map<string, number>>();
  for (const p of state.projects) {
    projectCost.set(p.id, 0);
    projectMD.set(p.id, 0);
    projectCostByQuarter.set(p.id, new Map(quarterKeys.map((q) => [q, 0])));
  }

  const addProjectQuarter = (projectId: ID, quarter: string, amount: number) => {
    projectCost.set(projectId, (projectCost.get(projectId) ?? 0) + amount);
    const qm = projectCostByQuarter.get(projectId);
    if (qm) qm.set(quarter, (qm.get(quarter) ?? 0) + amount);
  };

  const sowComputed = new Map<string, number>();
  const sowByQuarter = new Map<string, Map<string, number>>(
    state.sows.map((s) => [s.code, new Map(quarterKeys.map((q) => [q, 0]))]),
  );
  const pipelineByQuarter = new Map<string, number>(quarterKeys.map((q) => [q, 0]));
  const contractedValueByQuarter = new Map<string, number>(quarterKeys.map((q) => [q, 0]));

  const addContracted = (woCode: string, quarter: string, amount: number) => {
    sowComputed.set(woCode, (sowComputed.get(woCode) ?? 0) + amount);
    const qm = sowByQuarter.get(woCode);
    if (qm) qm.set(quarter, (qm.get(quarter) ?? 0) + amount);
    contractedValueByQuarter.set(quarter, (contractedValueByQuarter.get(quarter) ?? 0) + amount);
  };

  const addPipeline = (quarter: string, amount: number) => {
    pipelineByQuarter.set(quarter, (pipelineByQuarter.get(quarter) ?? 0) + amount);
  };

  // Auto cells (contracted OR pipeline) are deferred to pass 2 so each quarter's
  // baseline pool can be sized against the FULL auto MD — costing is uniform;
  // the WO only decides attribution. `woCode: null` = pipeline.
  interface PooledCell {
    projectId: ID;
    woCode: string | null;
    md: number;
    premiumFlex: boolean;
  }
  const pooledByQuarter = new Map<string, PooledCell[]>(quarterKeys.map((q) => [q, []]));

  const attribute = (woCode: string | null, quarter: string, cost: number) => {
    if (woCode !== null) addContracted(woCode, quarter, cost);
    else addPipeline(quarter, cost);
  };

  // Pass 1: accumulate MD for every project; classify each non-descoped cell.
  // Override cells cost immediately (flat); auto cells are pooled (regardless of
  // contracted vs pipeline).
  for (const est of state.estimates) {
    const row = rowById.get(est.rowId);
    if (!row) continue;
    const project = projectById.get(row.projectId);
    if (!project) continue;
    const skill = skillById.get(row.skillProfileId);
    const premiumFlex = skill?.premiumFlex ?? false;
    const quarter = quarterKeyOf(est.monthKey);
    const md = cellMD(est.fte, est.monthKey, businessDayOverrides);
    const rateOverride = row.rateOverride;

    // Every cell's MD counts toward its project (incl. descoped, for display).
    projectMD.set(project.id, (projectMD.get(project.id) ?? 0) + md);

    // Descoped projects are excluded from cost entirely.
    if (project.descoped) continue;

    const woRaw = project.woByQuarter[quarter];
    const woCode = typeof woRaw === 'string' && woRaw.length > 0 ? woRaw : null;

    if (rateOverride === null) {
      // Auto — deferred to the quarter's shared baseline pool.
      (pooledByQuarter.get(quarter) ?? []).push({ projectId: project.id, woCode, md, premiumFlex });
      continue;
    }

    // Override => flat rate, outside the pool; attributed by WO / pipeline.
    const cost = md * rateOverride;
    addProjectQuarter(project.id, quarter, cost);
    attribute(woCode, quarter, cost);
  }

  // Pass 2: per quarter, price the shared baseline pool (all auto cells) with
  // this quarter's own threshold, then attribute each cell by WO / pipeline.
  const quarters: QuarterCost[] = [];
  let baselineValue = 0;
  let flexValue = 0;

  for (const quarter of quarterKeys) {
    const cells = pooledByQuarter.get(quarter) ?? [];
    const pooledMD = cells.reduce((sum, c) => sum + c.md, 0);
    const f = pooledMD > 0 ? Math.min(1, rateConfig.baselineThresholdMD / pooledMD) : 0;
    let qBaseline = 0;
    let qFlex = 0;

    for (const c of cells) {
      const baselineMD = c.md * f;
      const flexMD = c.md - baselineMD;
      const baselinePart = baselineMD * rateConfig.baselineRate;
      const flexPart = flexMD * flexRateFor(c.premiumFlex);
      const cellCost = baselinePart + flexPart;

      qBaseline += baselinePart;
      qFlex += flexPart;
      addProjectQuarter(c.projectId, quarter, cellCost);
      attribute(c.woCode, quarter, cellCost);
    }

    baselineValue += qBaseline;
    flexValue += qFlex;
    quarters.push({
      quarterKey: quarter,
      pooledMD,
      baselineFraction: f,
      baselineValue: qBaseline,
      flexValue: qFlex,
      contractedValue: contractedValueByQuarter.get(quarter) ?? 0,
      pipelineValue: pipelineByQuarter.get(quarter) ?? 0,
    });
  }

  const sowEffective: SowEffective[] = [];
  let contractedValue = 0;
  for (const sow of state.sows) {
    const computed = sowComputed.get(sow.code) ?? 0;
    const override = sow.overrideValue ?? null;
    const effective = override ?? computed;
    sowEffective.push({ code: sow.code, computed, override, effective });
    contractedValue += effective;
  }

  let pipelineValue = 0;
  for (const v of pipelineByQuarter.values()) pipelineValue += v;

  return {
    quarters,
    contractedValue,
    pipelineValue,
    totalContractValue: contractedValue,
    projectCost,
    projectMD,
    projectCostByQuarter,
    sowComputed,
    sowByQuarter,
    sowEffective,
    pipelineByQuarter,
    baselineValue,
    flexValue,
  };
}
