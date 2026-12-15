// React binding layer. Components read derived numbers through these hooks so the
// engine roll-ups run inside a useMemo keyed on the immutable `data` snapshot —
// they recompute only when a mutation replaces `data`, not on unrelated renders.

import { useMemo } from 'react';
import type { AppState, ID, MonthKey, Resource, SkillProfile } from '@/domain/types';
import { projectNameReport, type ProjectNameReport } from '@/derive/projectNames';
import {
  computeCost,
  demandBySkillMonth,
  skillMonthRollup,
  supplyBySkillMonth,
  type CostBreakdown,
  type SkillMonthCell,
  type SkillMonthRollup,
} from '@/engine';
import { useStore } from './store';

export function useData(): AppState {
  return useStore((s) => s.data);
}

// The month-scoped hooks default to the capacity quarter (period.months) but
// accept an explicit month set so a quarter selector can drive them.

/**
 * Supply, demand and gap over one skills x months grid, in a single engine pass.
 * The engine memoizes on (snapshot, months) identity, so several components
 * asking for the same quarter share one computation.
 */
export function useSkillMonthRollup(months?: MonthKey[]): SkillMonthRollup {
  const data = useData();
  const ms = months ?? data.period.months;
  return useMemo(() => skillMonthRollup(data, ms), [data, ms]);
}

/** Supply only — for views that never ask for demand (Capacity). */
export function useSupplyBySkillMonth(months?: MonthKey[]): SkillMonthCell[] {
  const data = useData();
  const ms = months ?? data.period.months;
  return useMemo(() => supplyBySkillMonth(data, ms), [data, ms]);
}

/** Demand only. The unfiltered case reuses the shared roll-up's demand series. */
export function useDemandBySkillMonth(
  months?: MonthKey[],
  projectIds?: ReadonlyArray<ID>,
): SkillMonthCell[] {
  const data = useData();
  const ms = months ?? data.period.months;
  return useMemo(
    () =>
      projectIds ? demandBySkillMonth(data, ms, projectIds) : skillMonthRollup(data, ms).demand,
    [data, ms, projectIds],
  );
}

export function useCost(): CostBreakdown {
  const data = useData();
  return useMemo(() => computeCost(data), [data]);
}

/**
 * The project-name report: which projects are off the standard list, and what
 * to suggest (src/derive/projectNames.ts).
 *
 * KEYED ON `projects` AND `projectNames`, not on `data`, so an unrelated edit
 * (an FTE cell, a rate) keeps both arrays and recomputes nothing. Each card
 * asks for itself: one pass is linear in the project count, so twenty cards
 * cost twenty short loops on a name edit -- cheaper to read than a module-level
 * cache written during render.
 */
export function useProjectNameReport(): ProjectNameReport {
  const projects = useStore((s) => s.data.projects);
  const names = useStore((s) => s.data.projectNames);
  return useMemo(() => projectNameReport(projects, names), [projects, names]);
}

/**
 * Skill profiles sorted by their display order. Keyed on `data.skillProfiles`,
 * NOT `data` — otherwise every unrelated mutation returns a new array identity
 * and invalidates the downstream memos in all eight consumers.
 */
export function useOrderedSkills(): SkillProfile[] {
  const skillProfiles = useStore((s) => s.data.skillProfiles);
  return useMemo(() => [...skillProfiles].sort((a, b) => a.order - b.order), [skillProfiles]);
}

/**
 * The people staffed in one quarter, in `data.resources` order.
 *
 * This is the roster, and the roster is per quarter: `resourceQuarters` holds one
 * row per (person, quarter), so a person exists once in `data.resources` and
 * appears in as many quarters as they are staffed in. Every surface that used to
 * read `data.resources` and call it "the team" was answering for whichever
 * quarter it happened to be showing.
 *
 * Keyed on `data.resources` and `data.resourceQuarters`, NOT on `data` — the
 * same reason `useOrderedSkills` above is keyed narrowly. Keying on the whole
 * snapshot returns a new array identity on every unrelated mutation, and the
 * capacity grid's rows, columns and footer memos all hang off this one, so a
 * single edited FTE cell would rebuild every column in every area.
 *
 * The quarter is REQUIRED, unlike the month-scoped hooks above, which fall back
 * to `data.period.months`. `period` is pinned to Q3.26 in both the seed and the
 * live data, so the same courtesy here would silently mean "Q3.26 forever" —
 * which is exactly the bug the roster dimension exists to fix.
 */
export function useQuarterRoster(quarterKey: string): Resource[] {
  const resources = useStore((s) => s.data.resources);
  const resourceQuarters = useStore((s) => s.data.resourceQuarters);
  return useMemo(() => {
    const staffed = new Set(
      resourceQuarters.filter((m) => m.quarterKey === quarterKey).map((m) => m.resourceId),
    );
    return resources.filter((r) => staffed.has(r.id));
  }, [resources, resourceQuarters, quarterKey]);
}

/**
 * The set of Work Order codes that exist. Four views built this by hand.
 *
 * Used to tell a "credited to a WO" descoped project from an uncredited one —
 * `resolveCreditWo` only treats `creditWo` as a credit when the WO is real.
 * Keyed on `data.sows` so an unrelated mutation doesn't invalidate it.
 */
export function useKnownWoCodes(): ReadonlySet<string> {
  const sows = useStore((s) => s.data.sows);
  return useMemo(() => new Set(sows.map((s) => s.code)), [sows]);
}
