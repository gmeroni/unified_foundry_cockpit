'use client';

// The Capacity model, built once per render of the Team page.
//
// A HOOK FOR THE REASON useCockpitModel.ts GIVES: the Team hero's headcount and
// supply FTE and the roster's grids, rail and orphan banner must come out of ONE
// `buildCapacityModel` pass. They are rendered by different components now, and
// two passes would agree until one of them filtered its input.
//
// EVERY PERSON COUNT IS THE SELECTED QUARTER'S ROSTER, never `data.resources`.
// The two differ the moment anybody is staffed in one quarter and not another,
// which is the normal case: `data.resources` is the set of people the engagement
// has ever had, and this view is about who is on the team in Q4. Reading the
// global list here is what made Headcount identical in every quarter and made a
// person added while viewing Q4 appear in Q3 as well.
//
// THE CORRUPTION CHECK RUNS OVER THE WHOLE FILE, not over the quarter on
// screen, and that is the entire point of surfacing it: an orphan cell is
// invisible precisely where it lives. `orphanAllocations` is pure and cheap and
// had no caller until the orphan banner.

import { useMemo } from 'react';
import { AREAS } from '@/domain/period';
import { indexAllocations, quarterMonths } from '@/engine';
import { orphanAllocations } from '@/engine/capacity';
import { useData, useOrderedSkills, useQuarterRoster } from '@/state/hooks';
import { useSelectedQuarter } from '@/state/quarter';
import { buildCapacityModel, orphanReport, type CapacityModel } from './capacityModel';

export function useCapacityModel(): CapacityModel {
  const data = useData();
  const skills = useOrderedSkills();
  const { selectedQuarter, availableQuarters } = useSelectedQuarter();
  const months = useMemo(() => quarterMonths(selectedQuarter), [selectedQuarter]);
  const roster = useQuarterRoster(selectedQuarter);
  const allocIdx = useMemo(() => indexAllocations(data.allocations), [data.allocations]);

  const orphans = useMemo(
    () => orphanReport(orphanAllocations(data), data.resources, selectedQuarter, availableQuarters),
    [data, selectedQuarter, availableQuarters],
  );

  return useMemo(
    () =>
      buildCapacityModel({
        quarterKey: selectedQuarter,
        months,
        roster,
        skills,
        areaOrder: AREAS,
        allocIdx,
        orphans,
      }),
    [selectedQuarter, months, roster, skills, allocIdx, orphans],
  );
}
