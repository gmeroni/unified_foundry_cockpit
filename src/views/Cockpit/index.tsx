'use client';

// The Cockpit's body — the gap view of the Team page, without its hero.
//
// THIS WAS A PAGE AND IS NOT ONE ANY MORE. `/` is the Team page now
// (views/Team/index.tsx), which owns the hero, the view switch and the URL; this
// file is what it renders in the "Gap by skill" view. The standalone page role —
// a hero, a month-read band, then the instrument — is deleted, and so is the
// hero (CockpitHero.tsx): the Team hero carries the same quarter claim and
// the same net gap, beside the team's FTE.
//
// THE SHAPE IS STILL THE STRIPI OVERVIEW'S, WITH ONE DEPARTURE. The month table
// that used to be a full-width soft band ABOVE the heatmap is a compact card at
// the top of the rail (QuarterRead.tsx). A working surface opens on its
// instrument (DESIGN.md): the band put the heatmap a screen below the fold, and
// the surface it now shares with the roster has a switch to carry above it too.
// The table moved; its argument — every month column foots — did not.
//
// NOTHING IS DERIVED IN THIS FILE. Every figure, every band and every sentence
// comes out of cockpitModel.ts in one pass (useCockpitModel.ts), from the same
// (snapshot, months) roll-up the engine memoizes — so the hero's net gap, the
// month card, the heatmap's cells and the rail's ranking cannot disagree with
// each other. They disagreed before: the deficit list ran a continuous ramp
// while the heatmap beside it ran a quantised one, and the two drew different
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
//
// A FRAGMENT, NOT A WRAPPER, AND THE SHELL IS WHY. AppShell.css widens the
// container past 1800 only for a page that declares a second region, and it
// does it with `.shell:has(.layout) .shell__content > :not(.layout)` — a
// DIRECT-CHILD selector, so the layout has to be a child of <main>. Wrapping it
// in one <section> makes that selector match the wrapper instead, capping the
// rail grid at 1800 on a 3440 screen and quietly cancelling the whole ultrawide
// behaviour. The Team page composes this body as a sibling of its own hero and
// head for the same reason.

import { EmptyState, SectionCaption } from '@/components/ui';
import type { CockpitModel } from './cockpitModel';
import { GapHeatmap } from './GapHeatmap';
import { QuarterRead } from './QuarterRead';
import { ShortfallRail } from './ShortfallRail';
import { UnstaffedQuarter } from './UnstaffedQuarter';

export interface CockpitGapBodyProps {
  model: CockpitModel;
  lastStaffedQuarter: string | null;
}

export function CockpitGapBody({ model, lastStaffedQuarter }: CockpitGapBodyProps) {
  if (model.skillCount === 0) {
    return (
      <div className="card">
        <EmptyState
          title="No skills configured yet"
          hint="Add skill profiles in Data & Settings and this quarter gets a heatmap."
        />
      </div>
    );
  }

  if (model.unstaffed) {
    return <UnstaffedQuarter model={model} lastStaffedQuarter={lastStaffedQuarter} />;
  }

  return (
    <div className="layout page-inset">
      <div>
        <GapHeatmap model={model} />
        <SectionCaption>
          Need and Have are quarter averages and match the estimates screen row for row. Every month
          column foots to the net gap. Cover is grey wherever the quarter gap is inside tolerance,
          however low the percentage looks — 0% of 0.3 FTE is not a decision.
        </SectionCaption>
      </div>
      <aside>
        <QuarterRead model={model} />
        <ShortfallRail model={model} />
      </aside>
    </div>
  );
}

export default CockpitGapBody;
