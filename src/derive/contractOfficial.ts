// Official-value roll-up for the Contract view. DISPLAY-ONLY — never feeds the
// cost engine (mirrors views/Demand/estimateSplit). The engine works in
// computed "Actual" cost; the contract view shows the OFFICIAL figures:
//   • A Work Order's value = Σ client ESTIMATE of its contracted project-quarters
//     (NOT the internal FTE×rate Actual). A descoped CREDIT reduces this
//     estimate-computed. The manual Override wins when set:
//     effective = override ?? (estimateComputed − credit).
//   • Contracted by quarter = each WO's effective phased across the quarters it
//     covers by that WO's estimate share. WOs with no estimate home in the
//     horizon (lump-sum Q1.26 WOs) can't be placed in a visible quarter →
//     surfaced as `contractedUnphased`.
//   • Pipeline = client ESTIMATE, prorated across each active project's no-WO
//     quarters. Descoped stays on the engine's `descopedEstimateByQuarter`
//     (already Estimate-based, already excludes credited descoped).

import { useMemo } from 'react';
import type { AppState, ID } from '@/domain/types';
import type { CostBreakdown } from '@/engine';
import { orderedQuarters } from '@/engine';
import { useCost, useData } from '@/state/hooks';
import { projectEstimateSplit } from './project';

export interface OfficialSow {
  code: string;
  label?: string;
  /** Σ client Estimate of the WO's contracted project-quarters. */
  estimateComputed: number;
  /** Σ descoped clientEstimate credited against this WO (reduces computed). */
  credit: number;
  override: number | null;
  /** override ?? (estimateComputed − credit). */
  effective: number;
  estByQuarter: Map<string, number>;
  projectCount: number;
  order: number;
}

export interface OfficialContract {
  quarterKeys: string[];
  /** Per-WO official roll-up, in Sow.order. */
  sows: OfficialSow[];
  /** WO effective phased by quarter (by estimate share). */
  contractedByQuarter: Map<string, number>;
  /** Σ WO effective (official contract total). */
  contractedTotal: number;
  /** total − Σ phased (off-horizon / lump-sum WOs with no quarter home). */
  contractedUnphased: number;
  /** Prorated client Estimate for active projects' no-WO quarters (gross). */
  grossPipelineByQuarter: Map<string, number>;
  grossPipelineTotal: number;
  /** Engine's descoped Estimate spread (already excludes credited descoped). */
  descopedByQuarter: Map<string, number>;
  descopedTotal: number;
  /** gross − descoped, per quarter and total. */
  netPipelineByQuarter: Map<string, number>;
  netPipelineTotal: number;
  /** Per active project: no-WO quarterKey → Estimate € (for the matrix cells). */
  pipelineEstByProject: Map<ID, Map<string, number>>;
}

/** The slice of AppState the official roll-up reads. */
export type OfficialContractData = Pick<AppState, 'estimateMonths' | 'projects' | 'sows'>;

/** The slice of the engine's CostBreakdown the official roll-up reads. */
export type OfficialContractCost = Pick<
  CostBreakdown,
  'projectCostByQuarter' | 'sowEffective' | 'descopedEstimateByQuarter' | 'descopedEstimateTotal'
>;

/**
 * Memoized on BOTH argument identities. The function is pure, and in the app
 * both inputs are immutable snapshot-scoped objects — `data` is the store's
 * `AppState`, `cost` the (now snapshot-cached) `CostBreakdown` — so the result
 * for a given pair is a constant. Keying on the pair, not on `data` alone,
 * matters: `deriveOfficialContract` is public and a caller may legitimately pair
 * one state with a different cost breakdown.
 */
const officialCache = new WeakMap<
  OfficialContractData,
  WeakMap<OfficialContractCost, OfficialContract>
>();

/**
 * The official-value derivation as a PURE function — no React, so it can be
 * exercised directly. {@link useOfficialContract} is a thin memo wrapper over it.
 */
export function deriveOfficialContract(
  data: OfficialContractData,
  cost: OfficialContractCost,
): OfficialContract {
  let byCost = officialCache.get(data);
  if (!byCost) {
    byCost = new WeakMap<OfficialContractCost, OfficialContract>();
    officialCache.set(data, byCost);
  }
  const cached = byCost.get(cost);
  if (cached) return cached;

  const derived = deriveOfficialContractUncached(data, cost);
  byCost.set(cost, derived);
  return derived;
}

function deriveOfficialContractUncached(
  data: OfficialContractData,
  cost: OfficialContractCost,
): OfficialContract {
  const quarterKeys = orderedQuarters(data.estimateMonths);

  // One pass over active projects: split each project-quarter's prorated
  // client Estimate into contracted (→ its WO) vs pipeline (no WO).
  const woEstByQuarter = new Map<string, Map<string, number>>();
  const projectCountByCode = new Map<string, number>();
  const grossPipelineByQuarter = new Map<string, number>();
  const pipelineEstByProject = new Map<ID, Map<string, number>>();

  for (const p of data.projects) {
    if (p.archived || p.descoped) continue;
    const {
      quarters: qs,
      actualByQuarter: actualByQ,
      estimateByQuarter: estByQ,
    } = projectEstimateSplit(p, cost, { actualOverQuartersOnly: true });
    const codes = new Set<string>();
    let pipeMap: Map<string, number> | undefined;

    for (const q of qs) {
      const woRaw = p.woByQuarter[q];
      const wo = typeof woRaw === 'string' && woRaw.length > 0 ? woRaw : null;
      const est = estByQ.get(q) ?? 0;
      if (wo !== null) {
        codes.add(wo);
        const m = woEstByQuarter.get(wo) ?? new Map<string, number>();
        woEstByQuarter.set(wo, m);
        m.set(q, (m.get(q) ?? 0) + est);
      } else {
        // pipeline part: a no-WO quarter carrying Estimate OR Actual work.
        if (est === 0 && (actualByQ?.get(q) ?? 0) === 0) continue;
        grossPipelineByQuarter.set(q, (grossPipelineByQuarter.get(q) ?? 0) + est);
        if (!pipeMap) {
          pipeMap = new Map();
          pipelineEstByProject.set(p.id, pipeMap);
        }
        pipeMap.set(q, est);
      }
    }
    for (const c of codes) projectCountByCode.set(c, (projectCountByCode.get(c) ?? 0) + 1);
  }

  // Per-WO official roll-up. Credit comes from the engine (descoped credited
  // clientEstimate) and reduces the estimate-computed, not the override.
  const creditByCode = new Map(cost.sowEffective.map((s) => [s.code, s.credit]));
  const sows: OfficialSow[] = [...data.sows]
    .sort((a, b) => a.order - b.order)
    .map((s) => {
      const estByQuarter = woEstByQuarter.get(s.code) ?? new Map<string, number>();
      let estimateComputed = 0;
      estByQuarter.forEach((v) => (estimateComputed += v));
      const credit = creditByCode.get(s.code) ?? 0;
      const override = s.overrideValue ?? null;
      const effective = override ?? estimateComputed - credit;
      return {
        code: s.code,
        label: s.label,
        estimateComputed,
        credit,
        override,
        effective,
        estByQuarter,
        projectCount: projectCountByCode.get(s.code) ?? 0,
        order: s.order,
      };
    });

  // Contracted by quarter: phase each WO's effective by its estimate share.
  const contractedByQuarter = new Map<string, number>();
  let contractedTotal = 0;
  for (const s of sows) {
    contractedTotal += s.effective;
    let estTotal = 0;
    s.estByQuarter.forEach((v) => (estTotal += v));
    if (estTotal > 0) {
      s.estByQuarter.forEach((amt, q) => {
        contractedByQuarter.set(
          q,
          (contractedByQuarter.get(q) ?? 0) + s.effective * (amt / estTotal),
        );
      });
    }
    // else: no estimate quarter home → stays in `contractedUnphased`.
  }
  let phased = 0;
  contractedByQuarter.forEach((v) => (phased += v));
  const contractedUnphased = contractedTotal - phased;

  let grossPipelineTotal = 0;
  grossPipelineByQuarter.forEach((v) => (grossPipelineTotal += v));

  const descopedByQuarter = cost.descopedEstimateByQuarter;
  const descopedTotal = cost.descopedEstimateTotal;

  const netPipelineByQuarter = new Map<string, number>();
  for (const q of quarterKeys) {
    netPipelineByQuarter.set(
      q,
      (grossPipelineByQuarter.get(q) ?? 0) - (descopedByQuarter.get(q) ?? 0),
    );
  }
  const netPipelineTotal = grossPipelineTotal - descopedTotal;

  return {
    quarterKeys,
    sows,
    contractedByQuarter,
    contractedTotal,
    contractedUnphased,
    grossPipelineByQuarter,
    grossPipelineTotal,
    descopedByQuarter,
    descopedTotal,
    netPipelineByQuarter,
    netPipelineTotal,
    pipelineEstByProject,
  };
}

export function useOfficialContract(): OfficialContract {
  const data = useData();
  const cost = useCost();

  return useMemo<OfficialContract>(() => deriveOfficialContract(data, cost), [data, cost]);
}
