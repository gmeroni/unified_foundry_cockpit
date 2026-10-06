'use client';

// Cockpit — the app's central instrument, and the only read-only one.
//
// THE SHAPE IS THE STRIPI OVERVIEW: a compact mesh hero that asserts something
// true about the data, a soft band carrying the argument, then the heatmap in
// a two-region layout with a rail. design/mockups/01-overview-stripi.html is
// the reference and DESIGN.md is the law where the two disagree.
//
// NOTHING IS DERIVED IN THIS FILE. Every figure, every band and every sentence
// comes out of cockpitModel.ts in one pass, from the same (snapshot, months)
// roll-up the engine memoizes — so the hero's "covers 82%", the band's month
// table, the heatmap's cells and the rail's ranking cannot disagree with each
// other. They disagreed before: the deficit list ran a continuous ramp while
// the heatmap beside it ran a quantised one, and the two drew different
// colours for the same gap.
//
// THE GAP/DEMAND MODE SWITCH IS GONE, and that is a removal rather than an
// oversight. It toggled the whole grid between "supply − demand" and "demand
// FTE, shaded by intensity"; the reference screen has no switch because demand
// is a COLUMN now (Need), beside Have and Cover, so both numbers are on screen
// at once instead of one keystroke apart. The sequential demand heatmap itself
// still exists where it belongs — views/Demand/DemandRollup.tsx draws skill ×
// month demand for the estimates view — so nothing was lost, and the Cockpit
// stopped carrying a second grid that answered a question another screen owns.

import { useMemo } from 'react';
import { useData, useOrderedSkills, useQuarterRoster, useSkillMonthRollup } from '@/state/hooks';
import { useSelectedQuarter } from '@/state/quarter';
import { quarterMonths } from '@/engine';
import { EmptyState, SectionCaption, SectionHead } from '@/components/ui';
import { buildCockpitModel, projectsWithDemand } from './cockpitModel';
import { CockpitHero } from './CockpitHero';
import { QuarterRead } from './QuarterRead';
import { GapHeatmap } from './GapHeatmap';
import { ShortfallRail } from './ShortfallRail';
import { UnstaffedQuarter } from './UnstaffedQuarter';

export function Cockpit() {
  const { selectedQuarter, availableQuarters } = useSelectedQuarter();
  const data = useData();
  const skills = useOrderedSkills();
  const roster = useQuarterRoster(selectedQuarter);

  const months = useMemo(() => quarterMonths(selectedQuarter), [selectedQuarter]);
  const prevMonths = useMemo(() => {
    const i = availableQuarters.indexOf(selectedQuarter);
    return i > 0 ? quarterMonths(availableQuarters[i - 1]) : [];
  }, [availableQuarters, selectedQuarter]);

  // One engine pass for this quarter, and one for the previous, so every
  // headline figure can answer "vs what?".
  const { gap: gapCells } = useSkillMonthRollup(months);
  const prev = useSkillMonthRollup(prevMonths);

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

  // The quarter deltas. Averaged over the previous quarter's own month count,
  // because FTE is a rate — see engine/rollup.ts.
  //
  // AN EMPTY PREVIOUS QUARTER IS NOT A COMPARISON, and the first render said
  // otherwise out loud: `availableQuarters` is the PLANNING horizon, so the
  // quarter before Q3.26 exists as a runway quarter with no roster and no
  // demand — and the hero printed "up 11.33 FTE on the previous quarter", which
  // is the whole of supply presented as its own growth. A delta against zero is
  // arithmetic, not a comparison. `prevMonths.length > 0` was the old strip's
  // test too; it was wrong there and nobody saw it, because a small arrow and a
  // number say much less than a sentence does.
  const deltas = useMemo(() => {
    const none = { netGap: null, supply: null };
    if (prevMonths.length === 0) return none;
    const n = prevMonths.length;
    const sum = (cells: { fte: number }[]) => cells.reduce((s, c) => s + c.fte, 0);
    const prevSupply = sum(prev.supply) / n;
    const prevDemand = sum(prev.demand) / n;
    if (prevSupply === 0 && prevDemand === 0) return none;
    return {
      netGap: model.netGap - (prevSupply - prevDemand),
      supply: model.avgSupply - prevSupply,
    };
  }, [prev, prevMonths.length, model.netGap, model.avgSupply]);

  // The newest quarter before this one that actually holds a roster — the
  // "copy forward" offer only makes sense if there is something to copy.
  const lastStaffedQuarter = useMemo(() => {
    const staffed = new Set(data.resourceQuarters.map((m) => m.quarterKey));
    const before = availableQuarters.slice(0, availableQuarters.indexOf(selectedQuarter));
    for (let i = before.length - 1; i >= 0; i--) {
      if (staffed.has(before[i])) return before[i];
    }
    return null;
  }, [data.resourceQuarters, availableQuarters, selectedQuarter]);

  if (skills.length === 0) {
    return (
      <div className="card">
        <EmptyState
          title="No skills configured yet"
          hint="Add skill profiles in Data & Settings and this quarter gets a heatmap."
        />
      </div>
    );
  }

  // A FRAGMENT, NOT A WRAPPER, AND THE SHELL IS WHY. AppShell.css widens the
  // container past 1800 only for a page that declares a second region, and it
  // does it with `.shell:has(.layout) .shell__content > :not(.layout)` — a
  // DIRECT-CHILD selector, so the three blocks have to be children of <main>.
  // Wrapping them in one <section class="cockpit"> made that selector match
  // the wrapper instead, capping the rail grid at 1800 on a 3440 screen and
  // quietly cancelling the whole ultrawide behaviour this view exists to be
  // the first consumer of. The rhythm between the blocks is margin, below.
  return (
    <>
      <CockpitHero model={model} netGapDelta={deltas.netGap} supplyDelta={deltas.supply} />

      <QuarterRead model={model} />

      {model.unstaffed ? (
        <UnstaffedQuarter model={model} lastStaffedQuarter={lastStaffedQuarter} />
      ) : (
        <div className="layout page-inset">
          <div>
            <SectionHead
              title="Every skill, every month"
              note={
                <>
                  {model.outsideBand} of {model.cellCount} cells fall outside the ±0.5 FTE
                  tolerance. Rows are ordered worst quarter gap first.
                </>
              }
            />
            <GapHeatmap model={model} />
            <SectionCaption>
              Need and Have are quarter averages and match the estimates screen row for row. Every
              month column foots to the net gap. Cover is grey wherever the quarter gap is inside
              tolerance, however low the percentage looks — 0% of 0.3 FTE is not a decision.
            </SectionCaption>
          </div>
          <aside>
            <ShortfallRail model={model} />
          </aside>
        </div>
      )}
    </>
  );
}

export default Cockpit;
