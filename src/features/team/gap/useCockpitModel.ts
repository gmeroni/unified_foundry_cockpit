'use client';

// The Cockpit's model, built once per render of the Team page.
//
// A HOOK, NOT A COMPONENT'S BODY, BECAUSE THE TEAM PAGE'S HERO READS IT AND SO
// DOES THE GAP VIEW. The hero's net gap and worst cell, the head's tolerance
// sentence and the heatmap beneath them must come out of ONE `buildCockpitModel`
// pass, for the reason cockpitModel.ts opens with: they disagreed once when each
// derived its own. Two components calling `buildCockpitModel` separately would
// agree today and drift the first time one of them filters its input.
//
// THE QUARTER DELTAS ARE GONE WITH THE HERO THAT PRINTED THEM. "up 0.8 FTE on
// the previous quarter" was the old four-figure strip's second line; the Team
// hero has three figures and none of them compares quarters, so computing the
// previous quarter's roll-up on every render would be work nobody reads.

import { useMemo } from 'react';
import { quarterMonths } from '@/engine';
import { useData, useOrderedSkills, useQuarterRoster, useSkillMonthRollup } from '@/state/hooks';
import { useSelectedQuarter } from '@/state/quarter';
import { buildCockpitModel, projectsWithDemand, type CockpitModel } from './cockpitModel';

export interface CockpitView {
  model: CockpitModel;
  /**
   * The newest quarter before this one that actually holds a roster — the
   * "copy forward" offer only makes sense if there is something to copy.
   */
  lastStaffedQuarter: string | null;
}

export function useCockpitModel(): CockpitView {
  const { selectedQuarter, availableQuarters } = useSelectedQuarter();
  const data = useData();
  const skills = useOrderedSkills();
  const roster = useQuarterRoster(selectedQuarter);

  const months = useMemo(() => quarterMonths(selectedQuarter), [selectedQuarter]);
  const { gap: gapCells } = useSkillMonthRollup(months);

  const projectCount = useMemo(
    () => projectsWithDemand(data.projects, data.estimateRows, data.estimates, months),
    [data.projects, data.estimateRows, data.estimates, months],
  );

  const model = useMemo(
    () =>
      buildCockpitModel({
        quarterKey: selectedQuarter,
        months,
        skills,
        gapCells,
        rosterCount: roster.length,
        projectCount,
      }),
    [selectedQuarter, months, skills, gapCells, roster.length, projectCount],
  );

  const lastStaffedQuarter = useMemo(() => {
    const staffed = new Set(data.resourceQuarters.map((m) => m.quarterKey));
    const before = availableQuarters.slice(0, availableQuarters.indexOf(selectedQuarter));
    for (let i = before.length - 1; i >= 0; i--) {
      if (staffed.has(before[i])) return before[i];
    }
    return null;
  }, [data.resourceQuarters, availableQuarters, selectedQuarter]);

  return { model, lastStaffedQuarter };
}
