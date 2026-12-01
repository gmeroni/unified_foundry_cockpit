// The cost model: WHOLE-PROJECT, ORDERED tiered pricing, computed PER CALENDAR
// QUARTER. No project's AUTO man-days are ever SPLIT ACROSS TIERS — a project is
// baseline or flex as a whole, for the whole quarter.
//
// That is narrower than "one rate per project per quarter", which is what this
// header used to claim and which the code below contradicts twice: flex is
// per-skill (premium vs simple), so one flex project with both kinds of row
// bills two rates in the same quarter; and a row carrying a `rateOverride`
// bills flat at its own rate, so a project can carry as many rates as it has
// override rows. What the tiers guarantee is that AUTO effort is not split, not
// that a project has one rate.
//
// Per quarter, projects are walked in PROJECT-LIST ORDER (project.order) and
// their AUTO man-days accumulate against a baseline budget
// (rateConfig.baselineThresholdMD — data, not a constant, and editable in Data
// & Settings, so no figure is quoted here):
//   - while the running total INCLUDING a project stays within the budget, that
//     whole project bills at rateConfig.baselineRate.
//   - the first project that would push the running total OVER the budget — and
//     EVERY project after it that quarter — bills entirely at FLEX
//     (flexSimpleRate / flexPremiumRate by skill). HARD CUTOFF: once the budget
//     is crossed, no later project returns to baseline, even a small one.
//
// FLEX IS TWO PAIRS OF RATES, chosen by the project's `createdAt` against
// RATE_CUTOFF_ISO (src/domain/rates.ts): before it, the legacy
// flexSimpleRate/flexPremiumRate; on or after it, the FX-corrected
// newFlexSimpleRate/newFlexPremiumRate. A missing or empty `createdAt` sorts
// BEFORE the cutoff, so an old project with no timestamp keeps legacy rates.
// `resolveCellRate` is where that choice is made.
//
// STATUS, MEASURED — most of the above is DORMANT on the live dataset, and a
// reader of this header would not guess it. From data/oracle-baseline.txt:
// 55 of 70 estimate rows carry a `rateOverride` and so bill flat, bypassing the
// tiers entirely; `flexValue` is €0.00 in every quarter; the baseline budget has
// never been crossed (peak 144 auto MD against it); no project has ever been
// flex-tier, so the premium/simple flex split is unexercised; and 1 project of
// 23 is past the rate cutoff. Roughly 6.7% of portfolio cost reaches the tiering
// code below. The tiers are correct and well-tested (cost.test.ts,
// oracle.test.ts) — but a change here can be green in the oracle and still be
// untested against anything a client has seen.
//
// Only AUTO cells (row.rateOverride === null) participate in the ordering and the
// baseline/flex tiers. A per-row rate OVERRIDE bills FLAT (md * rateOverride),
// outside the budget entirely — it neither consumes the budget nor is billed at
// baseline/flex.
//
// `descoped` projects are excluded from cost entirely (cost 0), but their MD still
// counts in projectMD (and its per-quarter split, projectMDByQuarter) for
// display — neither MD map feeds any € figure. Each cell's cost is attributed to its WO
// (woByQuarter[q]) when contracted, else to pipelineByQuarter — the WO only
// decides ATTRIBUTION, never the rate.
//
// A descoped project's clientEstimate is a NEGATIVE adjustment. By default it
// reduces NET pipeline (removed opportunity). If the project sets `creditWo` to
// an existing WO, that estimate is instead a CREDIT against the WO: it lowers
// the WO's effective/contracted value and drops out of pipeline. Total portfolio
// is unchanged either way.
//
// The credit is attributed ACROSS the WO's billing quarters by value share, not
// to a single "the WO's billing quarter" — and when the WO is not billing
// anywhere yet (billingTotal === 0) it falls back to `projectSpread`: the
// descoped project's own MD share, then its WO quarters, then its earliest
// estimate quarter, then the first quarter of the horizon. So a credit against a
// not-yet-billing WO lands somewhere this header cannot predict in one line;
// `applyDescopedEstimates` and `projectSpread` are the specification for it.

import type {
  AppState,
  BusinessDayOverride,
  ID,
  MonthKey,
  Project,
  RateConfig,
} from '@/domain/types';
import { usesNewRates } from '@/domain/rates';
import {
  businessDaysInMonth,
  businessDaysInMonthIndexed,
  indexBusinessDayOverrides,
  orderedQuarters,
  quarterKeyOf,
} from './time';

export type ProjectTier = 'baseline' | 'flex';

/** Everything the rate model needs about one estimate cell. */
export interface CellRateInput {
  rateConfig: RateConfig;
  /** The cell's project — decides legacy vs post-cutoff flex rates. Undefined => legacy. */
  project: Pick<Project, 'createdAt'> | undefined;
  /** The row's flat €/day override, or null for the auto tiered rate. */
  rateOverride: number | null;
  /** Whether the row's skill profile is premium-flex. */
  premiumFlex: boolean;
  /** The project's whole-project tier for the cell's calendar quarter. */
  tier: ProjectTier;
}

/**
 * The €/day one estimate cell bills at — the SINGLE source of the rate model,
 * shared by this engine and the Demand grid's rate hints so the two can never
 * drift:
 *   • a row rate OVERRIDE bills flat, outside the baseline/flex tiers entirely;
 *   • an AUTO cell bills at the €baseline rate when its project is baseline-tier
 *     for that quarter, else at its skill's flex rate — project-aware, since
 *     projects created on/after the rate cutoff use the corrected newFlex* rates.
 */
export function resolveCellRate({
  rateConfig,
  project,
  rateOverride,
  premiumFlex,
  tier,
}: CellRateInput): number {
  if (rateOverride !== null) return rateOverride;
  if (tier === 'baseline') return rateConfig.baselineRate;
  const isNew = project ? usesNewRates(project) : false;
  if (premiumFlex) return isNew ? rateConfig.newFlexPremiumRate : rateConfig.flexPremiumRate;
  return isNew ? rateConfig.newFlexSimpleRate : rateConfig.flexSimpleRate;
}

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
  /** EVERY project × quarter: Σ cellMD. Display-only; Σ over quarters === projectMD. */
  projectMDByQuarter: Map<ID, Map<string, number>>;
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
export function cellMD(
  fte: number,
  month: MonthKey,
  overrides: ReadonlyArray<BusinessDayOverride>,
): number {
  return fte * businessDaysInMonth(month, overrides);
}

/**
 * Memoized per snapshot identity. `computeCost` is pure and `state` is replaced
 * wholesale by every store mutation, so the breakdown for a given snapshot is a
 * constant — and it was being recomputed ~25x per committed edit (once per
 * component instance holding a `useCost()`). A WeakMap retains nothing past the
 * snapshot itself. NOTE: the returned breakdown is treated as read-only by every
 * consumer; mutating it would now poison the cache.
 */
const costCache = new WeakMap<AppState, CostBreakdown>();

export function computeCost(state: AppState): CostBreakdown {
  const cached = costCache.get(state);
  if (cached) return cached;
  const breakdown = computeCostUncached(state);
  costCache.set(state, breakdown);
  return breakdown;
}

// ---------------------------------------------------------------------------
// The pass, in named phases.
//
// This was one ~300-line function with 33 iteration constructs. Splitting it
// changed no arithmetic and no iteration ORDER — float addition is not
// associative, so re-ordering any accumulation would move a rendered euro. Each
// phase reads the accumulators the previous one filled and adds its own.
// ---------------------------------------------------------------------------

/** Read-only indexes and derived orderings shared by every phase. */
interface Pass {
  state: AppState;
  rateConfig: RateConfig;
  projectById: Map<ID, Project>;
  /** Quarters spanned by the horizon plus any quarter an estimate falls in. */
  quarterKeys: string[];
  /** Project ids in list order — the sequence the baseline budget fills in. */
  orderedProjectIds: ID[];
}

/**
 * Auto cells (contracted OR pipeline) are deferred to the pricing phase so each
 * quarter's per-project tier can be decided against the FULL auto MD first.
 * `woCode: null` = pipeline. Override cells are priced immediately (flat).
 */
interface AutoCell {
  projectId: ID;
  woCode: string | null;
  md: number;
  premiumFlex: boolean;
}

/** Everything the phases accumulate into. */
interface Accumulators {
  projectCost: Map<ID, number>;
  projectMD: Map<ID, number>;
  projectMDByQuarter: Map<ID, Map<string, number>>;
  projectCostByQuarter: Map<ID, Map<string, number>>;
  sowComputed: Map<string, number>;
  sowByQuarter: Map<string, Map<string, number>>;
  pipelineByQuarter: Map<string, number>;
  contractedValueByQuarter: Map<string, number>;
  /** Descoped projects: MD per quarter, to spread their client Estimate. */
  descopedMDByProject: Map<ID, Map<string, number>>;
  autoByQuarter: Map<string, AutoCell[]>;
  /** quarter -> (projectId -> Σ auto MD) — drives the ordered budget allocation. */
  autoMDByProjectQuarter: Map<string, Map<ID, number>>;
}

/**
 * Fetch a bucket that the caller has already proved exists.
 *
 * Every per-quarter map is pre-filled from `quarterKeys`, which is built from
 * the horizon UNION the quarter of every estimate — so a cell's quarter is
 * always a key. The old code wrote `(autoByQuarter.get(q) ?? []).push(...)`,
 * which on a miss pushed into a throwaway array: the cell's MD still counted
 * but it was priced at €0, silently. If that invariant ever breaks, this
 * surfaces it instead.
 */
function bucket<K, V>(map: Map<K, V>, key: K, what: string): V {
  const value = map.get(key);
  if (value === undefined) {
    throw new Error(`computeCost: no ${what} bucket for '${String(key)}' — quarter keys are stale`);
  }
  return value;
}

function indexPass(state: AppState): Pass {
  return {
    state,
    rateConfig: state.rateConfig,
    projectById: new Map(state.projects.map((p) => [p.id, p])),
    // Defensive against stray cells outside the horizon.
    quarterKeys: orderedQuarters([
      ...state.estimateMonths,
      ...state.estimates.map((e) => e.monthKey),
    ]),
    orderedProjectIds: [...state.projects].sort((a, b) => a.order - b.order).map((p) => p.id),
  };
}

function emptyAccumulators({ state, quarterKeys }: Pass): Accumulators {
  // Every project gets 0-filled totals + per-quarter map, even with no cells.
  const projectCost = new Map<ID, number>();
  const projectMD = new Map<ID, number>();
  const projectMDByQuarter = new Map<ID, Map<string, number>>();
  const projectCostByQuarter = new Map<ID, Map<string, number>>();
  for (const p of state.projects) {
    projectCost.set(p.id, 0);
    projectMD.set(p.id, 0);
    projectMDByQuarter.set(p.id, new Map(quarterKeys.map((q) => [q, 0])));
    projectCostByQuarter.set(p.id, new Map(quarterKeys.map((q) => [q, 0])));
  }

  return {
    projectCost,
    projectMD,
    projectMDByQuarter,
    projectCostByQuarter,
    sowComputed: new Map<string, number>(),
    sowByQuarter: new Map(state.sows.map((s) => [s.code, new Map(quarterKeys.map((q) => [q, 0]))])),
    pipelineByQuarter: new Map(quarterKeys.map((q) => [q, 0])),
    contractedValueByQuarter: new Map(quarterKeys.map((q) => [q, 0])),
    descopedMDByProject: new Map<ID, Map<string, number>>(),
    autoByQuarter: new Map(quarterKeys.map((q) => [q, [] as AutoCell[]])),
    autoMDByProjectQuarter: new Map(quarterKeys.map((q) => [q, new Map<ID, number>()])),
  };
}

/** Add `amount` to a project's total and to its per-quarter cell. */
function addProjectQuarter(acc: Accumulators, projectId: ID, quarter: string, amount: number) {
  acc.projectCost.set(projectId, (acc.projectCost.get(projectId) ?? 0) + amount);
  const qm = acc.projectCostByQuarter.get(projectId);
  if (qm) qm.set(quarter, (qm.get(quarter) ?? 0) + amount);
}

/** Route a cell's cost to its WO (contracted) or to pipeline. */
function attribute(acc: Accumulators, woCode: string | null, quarter: string, cost: number): void {
  if (woCode === null) {
    acc.pipelineByQuarter.set(quarter, (acc.pipelineByQuarter.get(quarter) ?? 0) + cost);
    return;
  }
  acc.sowComputed.set(woCode, (acc.sowComputed.get(woCode) ?? 0) + cost);
  const qm = acc.sowByQuarter.get(woCode);
  if (qm) qm.set(quarter, (qm.get(quarter) ?? 0) + cost);
  acc.contractedValueByQuarter.set(
    quarter,
    (acc.contractedValueByQuarter.get(quarter) ?? 0) + cost,
  );
}

/**
 * PHASE 1 — classify. Accumulate MD for every project (descoped included, for
 * display), price the flat-rate override cells straight away, and defer the auto
 * cells with the per-project auto-MD tallies the tier phase needs.
 */
function classifyCells(pass: Pass, acc: Accumulators): void {
  const { state, rateConfig, projectById } = pass;
  const rowById = new Map(state.estimateRows.map((r) => [r.id, r]));
  const skillById = new Map(state.skillProfiles.map((s) => [s.id, s]));
  // One override index for the whole pass, instead of a linear scan per cell.
  const overrideIndex = indexBusinessDayOverrides(state.businessDayOverrides);

  for (const est of state.estimates) {
    const row = rowById.get(est.rowId);
    if (!row) continue;
    const project = projectById.get(row.projectId);
    if (!project) continue;
    const skill = skillById.get(row.skillProfileId);
    const premiumFlex = skill?.premiumFlex ?? false;
    const quarter = quarterKeyOf(est.monthKey);
    const md = est.fte * businessDaysInMonthIndexed(est.monthKey, overrideIndex);
    const rateOverride = row.rateOverride;

    acc.projectMD.set(project.id, (acc.projectMD.get(project.id) ?? 0) + md);
    const mdq = bucket(acc.projectMDByQuarter, project.id, 'project MD');
    mdq.set(quarter, bucket(mdq, quarter, 'project-quarter MD') + md);

    // ARCHIVED FIRST, and before the descoped branch on purpose: an archived
    // project reaches no figure at all, so it must not even record the
    // per-quarter MD that phase 4 uses to place a descoped client Estimate. A
    // project that is both would otherwise still SUBTRACT its estimate from
    // pipeline -- the one outcome archiving is supposed to rule out.
    //
    // `continue` here and not a filter on `state.projects`: keeping the project
    // in `projectById` and in the 0-fill at `emptyAccumulators` is what keeps
    // `projectCost.get(id)` a 0 rather than an `undefined`, and an undefined
    // there sends `projectEstimateSplit` down proratedEstimateByQuarter's
    // EVEN-SPLIT branch -- so an archived card would render an estimate spread
    // the app never computed. It also keeps it out of `autoMDByProjectQuarter`,
    // so `assignTiers` never sees it and cannot bill it at the `?? 'flex'`
    // fallback.
    if (project.archived) continue;

    // Descoped projects are excluded from cost, but their MD per quarter decides
    // which quarter(s) their client Estimate is attributed to (phase 4).
    if (project.descoped) {
      let m = acc.descopedMDByProject.get(project.id);
      if (!m) acc.descopedMDByProject.set(project.id, (m = new Map<string, number>()));
      m.set(quarter, (m.get(quarter) ?? 0) + md);
      continue;
    }

    const woRaw = project.woByQuarter[quarter];
    const woCode = typeof woRaw === 'string' && woRaw.length > 0 ? woRaw : null;

    if (rateOverride === null) {
      bucket(acc.autoByQuarter, quarter, 'auto-cell').push({
        projectId: project.id,
        woCode,
        md,
        premiumFlex,
      });
      const mdByProj = bucket(acc.autoMDByProjectQuarter, quarter, 'auto-MD');
      mdByProj.set(project.id, (mdByProj.get(project.id) ?? 0) + md);
      continue;
    }

    // Override => flat rate, outside the budget; attributed by WO / pipeline.
    const cost =
      md * resolveCellRate({ rateConfig, project, rateOverride, premiumFlex, tier: 'flex' });
    addProjectQuarter(acc, project.id, quarter, cost);
    attribute(acc, woCode, quarter, cost);
  }
}

/**
 * PHASE 2 — assign tiers. Per quarter, fill the baseline budget in project
 * order, whole projects only, hard cutoff once the budget is crossed.
 */
function assignTiers(pass: Pass, acc: Accumulators): Map<ID, Map<string, ProjectTier>> {
  const { quarterKeys, orderedProjectIds, rateConfig } = pass;
  const projectTierByQuarter = new Map<ID, Map<string, ProjectTier>>();

  const setTier = (projectId: ID, quarter: string, tier: ProjectTier) => {
    let pm = projectTierByQuarter.get(projectId);
    if (!pm) projectTierByQuarter.set(projectId, (pm = new Map<string, ProjectTier>()));
    pm.set(quarter, tier);
  };

  for (const quarter of quarterKeys) {
    const mdByProj = bucket(acc.autoMDByProjectQuarter, quarter, 'auto-MD');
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
  return projectTierByQuarter;
}

/** PHASE 3 — price each auto cell at its project's whole-project tier. */
function priceAutoCells(
  pass: Pass,
  acc: Accumulators,
  projectTierByQuarter: Map<ID, Map<string, ProjectTier>>,
): { quarters: QuarterCost[]; baselineValue: number; flexValue: number } {
  const { quarterKeys, rateConfig, projectById } = pass;
  const quarters: QuarterCost[] = [];
  let baselineValue = 0;
  let flexValue = 0;

  for (const quarter of quarterKeys) {
    const cells = bucket(acc.autoByQuarter, quarter, 'auto-cell');
    let pooledMD = 0;
    let baselineMD = 0;
    let qBaseline = 0;
    let qFlex = 0;

    for (const c of cells) {
      pooledMD += c.md;
      const tier = projectTierByQuarter.get(c.projectId)?.get(quarter) ?? 'flex';
      const cellCost =
        c.md *
        resolveCellRate({
          rateConfig,
          project: projectById.get(c.projectId),
          rateOverride: null,
          premiumFlex: c.premiumFlex,
          tier,
        });
      if (tier === 'baseline') {
        qBaseline += cellCost;
        baselineMD += c.md;
      } else {
        qFlex += cellCost;
      }
      addProjectQuarter(acc, c.projectId, quarter, cellCost);
      attribute(acc, c.woCode, quarter, cellCost);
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
      contractedValue: acc.contractedValueByQuarter.get(quarter) ?? 0,
      pipelineValue: acc.pipelineByQuarter.get(quarter) ?? 0,
    });
  }

  return { quarters, baselineValue, flexValue };
}

/**
 * PHASE 4 — descoped client Estimates. Per descoped project with a positive
 * clientEstimate, one of two paths:
 *   - `creditWo` set to an EXISTING WO => a CREDIT against that WO: it reduces
 *     the WO's effective value (and the contracted total), attributed to the
 *     WO's billing quarter(s). NOT a pipeline reduction, and it does not appear
 *     in descopedEstimateByQuarter.
 *   - otherwise => removed opportunity: reduces NET pipeline, spread across the
 *     quarters the project had effort in (fallbacks in `projectSpread`).
 */
function applyDescopedEstimates(
  pass: Pass,
  acc: Accumulators,
  quarters: QuarterCost[],
): {
  descopedEstimateByQuarter: Map<string, number>;
  descopedEstimateTotal: number;
  sowCreditByCode: Map<string, number>;
} {
  const { state, quarterKeys } = pass;
  const knownWo = new Set(state.sows.map((s) => s.code));
  const descopedEstimateByQuarter = new Map<string, number>(quarterKeys.map((q) => [q, 0]));
  const sowCreditByCode = new Map<string, number>();
  const creditByQuarter = new Map<string, number>(quarterKeys.map((q) => [q, 0]));
  let descopedEstimateTotal = 0;

  const addDescoped = (q: string, amount: number) =>
    descopedEstimateByQuarter.set(q, (descopedEstimateByQuarter.get(q) ?? 0) + amount);
  const addCredit = (q: string, amount: number) =>
    creditByQuarter.set(q, (creditByQuarter.get(q) ?? 0) + amount);

  // The quarter(s) a descoped project's € spreads over, as [quarter, share]:
  // its own effort quarters (by MD share); else its WO quarters; else its
  // earliest estimate quarter; else the first quarter of the horizon.
  const projectSpread = (p: Project): Array<[string, number]> => {
    const mdByQ = acc.descopedMDByProject.get(p.id);
    const totalMD = mdByQ ? [...mdByQ.values()].reduce((a, b) => a + b, 0) : 0;
    if (mdByQ && totalMD > 0) return [...mdByQ].map(([q, md]) => [q, md / totalMD]);
    const woQuarters = Object.keys(p.woByQuarter).filter((q) => quarterKeys.includes(q));
    const sortedMonths = [...p.estimateMonths].sort();
    const targets =
      woQuarters.length > 0
        ? woQuarters
        : sortedMonths.length > 0
          ? [quarterKeyOf(sortedMonths[0]!)]
          : quarterKeys.slice(0, 1);
    const share = 1 / (targets.length || 1);
    return targets.map((q) => [q, share]);
  };

  for (const p of state.projects) {
    // `p.archived` first: archived beats descoped, so a project that is both
    // contributes no negative adjustment. classifyCells already withheld its
    // descopedMDByProject entry, but this loop reads `state.projects` directly
    // and would otherwise fall through to the no-MD spread below.
    if (p.archived) continue;
    if (!p.descoped || p.clientEstimate == null || p.clientEstimate <= 0) continue;
    const est = p.clientEstimate;
    const creditWo = resolveCreditWo(p, knownWo);

    if (creditWo) {
      sowCreditByCode.set(creditWo, (sowCreditByCode.get(creditWo) ?? 0) + est);
      // Attribute to the WO's billing quarters (by value share); if it isn't
      // billing anywhere yet, fall back to the descoped project's own spread.
      const byQ = acc.sowByQuarter.get(creditWo);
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

  return { descopedEstimateByQuarter, descopedEstimateTotal, sowCreditByCode };
}

/** PHASE 5 — per-WO effective value, net of credits; the contracted total sums it. */
function rollUpSows(
  pass: Pass,
  acc: Accumulators,
  sowCreditByCode: Map<string, number>,
): { sowEffective: SowEffective[]; contractedValue: number } {
  const sowEffective: SowEffective[] = [];
  let contractedValue = 0;
  for (const sow of pass.state.sows) {
    const computed = acc.sowComputed.get(sow.code) ?? 0;
    const override = sow.overrideValue ?? null;
    const credit = sowCreditByCode.get(sow.code) ?? 0;
    const effective = (override ?? computed) - credit;
    sowEffective.push({ code: sow.code, computed, override, credit, effective });
    contractedValue += effective;
  }
  return { sowEffective, contractedValue };
}

function computeCostUncached(state: AppState): CostBreakdown {
  const pass = indexPass(state);
  const acc = emptyAccumulators(pass);

  classifyCells(pass, acc);
  const projectTierByQuarter = assignTiers(pass, acc);
  const { quarters, baselineValue, flexValue } = priceAutoCells(pass, acc, projectTierByQuarter);

  let pipelineValue = 0;
  for (const v of acc.pipelineByQuarter.values()) pipelineValue += v;

  const { descopedEstimateByQuarter, descopedEstimateTotal, sowCreditByCode } =
    applyDescopedEstimates(pass, acc, quarters);
  const { sowEffective, contractedValue } = rollUpSows(pass, acc, sowCreditByCode);

  return {
    quarters,
    contractedValue,
    pipelineValue,
    totalContractValue: contractedValue,
    projectCost: acc.projectCost,
    projectMD: acc.projectMD,
    projectMDByQuarter: acc.projectMDByQuarter,
    projectCostByQuarter: acc.projectCostByQuarter,
    projectTierByQuarter,
    sowComputed: acc.sowComputed,
    sowByQuarter: acc.sowByQuarter,
    sowEffective,
    pipelineByQuarter: acc.pipelineByQuarter,
    descopedEstimateByQuarter,
    descopedEstimateTotal,
    baselineValue,
    flexValue,
  };
}
