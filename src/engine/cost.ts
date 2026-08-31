// The cost model: WHOLE-PROJECT, ORDERED tiered pricing, computed PER CALENDAR
// QUARTER. There is NO rate averaging — every project is billed entirely at one
// rate per quarter.
//
// Per quarter, projects are walked in PROJECT-LIST ORDER (project.order) and
// their AUTO man-days accumulate against a baseline budget (baselineThresholdMD,
// e.g. 420 MD/quarter):
//   - while the running total INCLUDING a project stays within the budget, that
//     whole project bills at the €baselineRate (833).
//   - the first project that would push the running total OVER the budget — and
//     EVERY project after it that quarter — bills entirely at FLEX
//     (flexSimpleRate / flexPremiumRate by skill). HARD CUTOFF: once the budget
//     is crossed, no later project returns to baseline, even a small one.
// So a project is baseline-or-flex as a whole; its man-days are never split.
//
// Only AUTO cells (row.rateOverride === null) participate in the ordering and the
// baseline/flex tiers. A per-row rate OVERRIDE bills FLAT (md * rateOverride),
// outside the budget entirely — it neither consumes the budget nor is billed at
// baseline/flex.
//
// `descoped` projects are excluded from cost entirely (cost 0), but their MD still
// counts in projectMD for display. Each cell's cost is attributed to its WO
// (woByQuarter[q]) when contracted, else to pipelineByQuarter — the WO only
// decides ATTRIBUTION, never the rate.
//
// A descoped project's clientEstimate is a NEGATIVE adjustment. By default it
// reduces NET pipeline (removed opportunity). If the project sets `creditWo` to
// an existing WO, that estimate is instead a CREDIT against the WO: it lowers
// the WO's effective/contracted value (attributed to the WO's billing quarter)
// and drops out of pipeline. Total portfolio is unchanged either way.

import type { AppState, BusinessDayOverride, ID, MonthKey, Project } from '../domain/types';
import { usesNewRates } from '../domain/rates';
import { businessDaysInMonth, orderedQuarters, quarterKeyOf } from './time';

export type ProjectTier = 'baseline' | 'flex';

/**
 * The WO a project's descoped estimate is CREDITED against, or null. It's a
 * credit only when `creditWo` names a WO that exists in `knownWoCodes`;
 * otherwise the estimate stays a pipeline reduction. The single source of truth
 * for this rule — shared by the cost engine, the Pipeline panel, and the Demand
 * filter so they never disagree. Callers apply the descoped / positive-estimate
 * guards themselves.
 */
export function resolveCreditWo(
  project: Pick<Project, 'creditWo'>,
  knownWoCodes: ReadonlySet<string>,
): string | null {
  return project.creditWo && knownWoCodes.has(project.creditWo) ? project.creditWo : null;
}

export interface SowEffective {
  code: string;
  computed: number;
  override: number | null;
  credit: number; // Σ descoped clientEstimate credited against this WO (reduces effective)
  effective: number; // (override ?? computed) − credit
}

/** Per-calendar-quarter contract rollup. */
export interface QuarterCost {
  quarterKey: string; // 'Q3.26'
  pooledMD: number; // Σ md of ALL auto cells (contracted + pipeline) this quarter
  baselineMD: number; // Σ md of auto cells in baseline-tier projects
  baselineFraction: number; // baselineMD / pooledMD (share of auto effort at baseline)
  baselineValue: number;
  flexValue: number;
  contractedValue: number; // Σ cost of cells with a WO this quarter (auto + override)
  pipelineValue: number; // Σ cost of cells without a WO this quarter (auto + override)
}

export interface CostBreakdown {
  quarters: QuarterCost[]; // one per quarter spanned by the estimate horizon, chronological
  contractedValue: number; // Σ sowEffective (contract total, override-aware)
  pipelineValue: number; // Σ pipeline (total across quarters)
  totalContractValue: number; // === contractedValue (kept name for existing consumers: KPIs/Contract)
  projectCost: Map<ID, number>; // EVERY project: contracted + pipeline total
  projectMD: Map<ID, number>; // EVERY project: Σ cellMD (incl. descoped)
  projectCostByQuarter: Map<ID, Map<string, number>>; // EVERY project × quarter
  /** Per project × quarter, the tier its AUTO cells billed at ('baseline' | 'flex'). */
  projectTierByQuarter: Map<ID, Map<string, ProjectTier>>;
  sowComputed: Map<string, number>; // contracted per WO, total across quarters
  sowByQuarter: Map<string, Map<string, number>>; // contracted per WO × quarter
  sowEffective: SowEffective[]; // per state.sows, computed vs override (contracted)
  pipelineByQuarter: Map<string, number>; // GROSS pipeline total per quarter
  /**
   * The negative pipeline adjustment from DESCOPED projects, per quarter: each
   * descoped project's client Estimate (€) distributed across the quarters it had
   * effort in (by MD share). `pipelineByQuarter`/`pipelineValue` stay GROSS —
   * net pipeline = gross − this. Positive numbers (subtract them).
   */
  descopedEstimateByQuarter: Map<string, number>;
  descopedEstimateTotal: number; // Σ client Estimate of descoped projects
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

  // Flex rate is project-aware: projects created on/after the rate cutoff bill at
  // the corrected newFlex* rates; earlier projects keep the legacy flex* rates.
  const flexRateFor = (premiumFlex: boolean, projectId: ID): number => {
    const project = projectById.get(projectId);
    const isNew = project ? usesNewRates(project) : false;
    const simple = isNew ? rateConfig.newFlexSimpleRate : rateConfig.flexSimpleRate;
    const premium = isNew ? rateConfig.newFlexPremiumRate : rateConfig.flexPremiumRate;
    return premiumFlex ? premium : simple;
  };

  // Quarters span the estimate horizon plus any quarter an estimate actually
  // falls in (defensive against stray cells outside the horizon).
  const quarterKeys = orderedQuarters([
    ...state.estimateMonths,
    ...state.estimates.map((e) => e.monthKey),
  ]);

  // Projects in list order — the sequence the baseline budget is filled in.
  const orderedProjectIds = [...state.projects]
    .sort((a, b) => a.order - b.order)
    .map((p) => p.id);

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

  // Descoped projects: MD per quarter, to spread their client Estimate by quarter.
  const descopedMDByProject = new Map<ID, Map<string, number>>();

  const addContracted = (woCode: string, quarter: string, amount: number) => {
    sowComputed.set(woCode, (sowComputed.get(woCode) ?? 0) + amount);
    const qm = sowByQuarter.get(woCode);
    if (qm) qm.set(quarter, (qm.get(quarter) ?? 0) + amount);
    contractedValueByQuarter.set(quarter, (contractedValueByQuarter.get(quarter) ?? 0) + amount);
  };

  const addPipeline = (quarter: string, amount: number) => {
    pipelineByQuarter.set(quarter, (pipelineByQuarter.get(quarter) ?? 0) + amount);
  };

  const attribute = (woCode: string | null, quarter: string, cost: number) => {
    if (woCode !== null) addContracted(woCode, quarter, cost);
    else addPipeline(quarter, cost);
  };

  // Auto cells (contracted OR pipeline) are deferred to pass 2 so each quarter's
  // per-project tier can be decided against the FULL auto MD first. `woCode: null`
  // = pipeline. Override cells cost immediately (flat), outside the budget.
  interface AutoCell {
    projectId: ID;
    woCode: string | null;
    md: number;
    premiumFlex: boolean;
  }
  const autoByQuarter = new Map<string, AutoCell[]>(quarterKeys.map((q) => [q, []]));
  // quarter -> (projectId -> Σ auto MD) — drives the ordered budget allocation.
  const autoMDByProjectQuarter = new Map<string, Map<ID, number>>(
    quarterKeys.map((q) => [q, new Map<ID, number>()]),
  );

  // Pass 1: accumulate MD for every project; classify each non-descoped cell.
  // Override cells cost immediately (flat); auto cells are deferred to pass 2.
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

    // Descoped projects are excluded from cost, but we track their MD per quarter
    // so their client Estimate can be attributed to the right quarter(s) below.
    if (project.descoped) {
      let m = descopedMDByProject.get(project.id);
      if (!m) {
        m = new Map<string, number>();
        descopedMDByProject.set(project.id, m);
      }
      m.set(quarter, (m.get(quarter) ?? 0) + md);
      continue;
    }

    const woRaw = project.woByQuarter[quarter];
    const woCode = typeof woRaw === 'string' && woRaw.length > 0 ? woRaw : null;

    if (rateOverride === null) {
      // Auto — deferred; also tally the project's auto MD for the budget order.
      (autoByQuarter.get(quarter) ?? []).push({ projectId: project.id, woCode, md, premiumFlex });
      const mdByProj = autoMDByProjectQuarter.get(quarter);
      if (mdByProj) mdByProj.set(project.id, (mdByProj.get(project.id) ?? 0) + md);
      continue;
    }

    // Override => flat rate, outside the budget; attributed by WO / pipeline.
    const cost = md * rateOverride;
    addProjectQuarter(project.id, quarter, cost);
    attribute(woCode, quarter, cost);
  }

  // Decide each project's tier per quarter: fill the baseline budget in project
  // order, whole projects only, hard cutoff once the budget is crossed.
  const projectTierByQuarter = new Map<ID, Map<string, ProjectTier>>();
  const setTier = (projectId: ID, quarter: string, tier: ProjectTier) => {
    let pm = projectTierByQuarter.get(projectId);
    if (!pm) {
      pm = new Map<string, ProjectTier>();
      projectTierByQuarter.set(projectId, pm);
    }
    pm.set(quarter, tier);
  };

  for (const quarter of quarterKeys) {
    const mdByProj = autoMDByProjectQuarter.get(quarter) ?? new Map<ID, number>();
    let cumulative = 0;
    let cutoff = false;
    for (const projectId of orderedProjectIds) {
      const md = mdByProj.get(projectId) ?? 0;
      if (md <= 0) continue; // no auto effort this quarter — doesn't consume budget
      if (!cutoff && cumulative + md <= rateConfig.baselineThresholdMD) {
        setTier(projectId, quarter, 'baseline');
        cumulative += md;
      } else {
        setTier(projectId, quarter, 'flex');
        cutoff = true; // hard cutoff — every later project this quarter is flex
      }
    }
  }

  // Pass 2: price each auto cell at its project's whole-project tier for the quarter.
  const quarters: QuarterCost[] = [];
  let baselineValue = 0;
  let flexValue = 0;

  for (const quarter of quarterKeys) {
    const cells = autoByQuarter.get(quarter) ?? [];
    let pooledMD = 0;
    let baselineMD = 0;
    let qBaseline = 0;
    let qFlex = 0;

    for (const c of cells) {
      pooledMD += c.md;
      const tier = projectTierByQuarter.get(c.projectId)?.get(quarter) ?? 'flex';
      let cellCost: number;
      if (tier === 'baseline') {
        cellCost = c.md * rateConfig.baselineRate;
        qBaseline += cellCost;
        baselineMD += c.md;
      } else {
        cellCost = c.md * flexRateFor(c.premiumFlex, c.projectId);
        qFlex += cellCost;
      }
      addProjectQuarter(c.projectId, quarter, cellCost);
      attribute(c.woCode, quarter, cellCost);
    }

    baselineValue += qBaseline;
    flexValue += qFlex;
    quarters.push({
      quarterKey: quarter,
      pooledMD,
      baselineMD,
      baselineFraction: pooledMD > 0 ? baselineMD / pooledMD : 0,
      baselineValue: qBaseline,
      flexValue: qFlex,
      contractedValue: contractedValueByQuarter.get(quarter) ?? 0,
      pipelineValue: pipelineByQuarter.get(quarter) ?? 0,
    });
  }

  let pipelineValue = 0;
  for (const v of pipelineByQuarter.values()) pipelineValue += v;

  // Descoped client Estimate handling. Per descoped project with a positive
  // clientEstimate, one of two paths:
  //   - `creditWo` set to an EXISTING WO => a CREDIT against that WO: it reduces
  //     the WO's effective value (and the contracted total), attributed to the
  //     WO's billing quarter(s). It is NOT a pipeline reduction and does not
  //     appear in descopedEstimateByQuarter.
  //   - otherwise => removed opportunity: reduces NET pipeline, spread across
  //     the quarters the project had effort in (fallbacks below).
  const knownWo = new Set(state.sows.map((s) => s.code));
  const descopedEstimateByQuarter = new Map<string, number>(quarterKeys.map((q) => [q, 0]));
  let descopedEstimateTotal = 0;
  const sowCreditByCode = new Map<string, number>();
  const creditByQuarter = new Map<string, number>(quarterKeys.map((q) => [q, 0]));
  const addDescoped = (q: string, amount: number) =>
    descopedEstimateByQuarter.set(q, (descopedEstimateByQuarter.get(q) ?? 0) + amount);
  const addCredit = (q: string, amount: number) =>
    creditByQuarter.set(q, (creditByQuarter.get(q) ?? 0) + amount);

  // The quarter(s) a descoped project's € spreads over, as [quarter, share]:
  // its own effort quarters (by MD share); else its WO quarters; else its
  // earliest estimate quarter; else the first quarter of the horizon.
  const projectSpread = (p: (typeof state.projects)[number]): Array<[string, number]> => {
    const mdByQ = descopedMDByProject.get(p.id);
    const totalMD = mdByQ ? [...mdByQ.values()].reduce((a, b) => a + b, 0) : 0;
    if (mdByQ && totalMD > 0) return [...mdByQ].map(([q, md]) => [q, md / totalMD]);
    const woQuarters = Object.keys(p.woByQuarter).filter((q) => quarterKeys.includes(q));
    const sortedMonths = [...p.estimateMonths].sort();
    const targets =
      woQuarters.length > 0
        ? woQuarters
        : sortedMonths.length > 0
          ? [quarterKeyOf(sortedMonths[0])]
          : quarterKeys.slice(0, 1);
    const share = 1 / (targets.length || 1);
    return targets.map((q) => [q, share]);
  };

  for (const p of state.projects) {
    if (!p.descoped || p.clientEstimate == null || p.clientEstimate <= 0) continue;
    const est = p.clientEstimate;
    const creditWo = resolveCreditWo(p, knownWo);

    if (creditWo) {
      sowCreditByCode.set(creditWo, (sowCreditByCode.get(creditWo) ?? 0) + est);
      // Attribute to the WO's billing quarters (by value share); if it isn't
      // billing anywhere yet, fall back to the descoped project's own spread.
      const byQ = sowByQuarter.get(creditWo);
      const billing = byQ ? [...byQ].filter(([, v]) => v > 0) : [];
      const billingTotal = billing.reduce((a, [, v]) => a + v, 0);
      if (billingTotal > 0) {
        for (const [q, v] of billing) addCredit(q, est * (v / billingTotal));
      } else {
        for (const [q, share] of projectSpread(p)) addCredit(q, est * share);
      }
      continue;
    }

    descopedEstimateTotal += est;
    for (const [q, share] of projectSpread(p)) addDescoped(q, est * share);
  }

  // Apply WO credits to the per-quarter contracted figures (may go negative for
  // a pure-credit WO — the UI clamps bars but shows the real signed number).
  for (const qc of quarters) {
    const credit = creditByQuarter.get(qc.quarterKey) ?? 0;
    if (credit !== 0) qc.contractedValue -= credit;
  }

  // Per-WO effective value, now net of any credit; the contracted total sums it.
  const sowEffective: SowEffective[] = [];
  let contractedValue = 0;
  for (const sow of state.sows) {
    const computed = sowComputed.get(sow.code) ?? 0;
    const override = sow.overrideValue ?? null;
    const credit = sowCreditByCode.get(sow.code) ?? 0;
    const effective = (override ?? computed) - credit;
    sowEffective.push({ code: sow.code, computed, override, credit, effective });
    contractedValue += effective;
  }

  return {
    quarters,
    contractedValue,
    pipelineValue,
    totalContractValue: contractedValue,
    projectCost,
    projectMD,
    projectCostByQuarter,
    projectTierByQuarter,
    sowComputed,
    sowByQuarter,
    sowEffective,
    pipelineByQuarter,
    descopedEstimateByQuarter,
    descopedEstimateTotal,
    baselineValue,
    flexValue,
  };
}
