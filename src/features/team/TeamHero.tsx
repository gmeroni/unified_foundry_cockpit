// The Team hero: one band for both views, replacing the Cockpit's and
// Capacity's. The arrangement is `ui/PageHero`; the SENTENCES and the three
// figures are this file's.
//
// THE HEADLINE IS THE COCKPIT'S QUARTER CLAIM, AND IT STAYS ON THE ROSTER VIEW.
// "September is short three skills" is a claim about the data, computed in
// cockpitModel.ts, and it is the reason anybody opens the roster: the roster is
// where that sentence gets acted on. Capacity's own claim ("July is 0.5 FTE
// thinner than the rest of the quarter") is still computed by capacityModel.ts
// and is the rail's heading on the roster view, so nothing it said is lost — it
// just is not asked to share a page title with the gap.
//
// THREE FIGURES, NOT EIGHT. The two heroes carried four each, and half of them
// restated each other (Staffed supply on both, Demand against it). What is left
// is the one question this page answers, as three numbers that read left to
// right as an argument: the team's FTE, what it is short, and the one cell it is
// shortest in. The lead tile is the team, because it is the thing the roster view
// edits and the thing the gap view is measured against.
//
// COMPACT, BECAUSE A WORKING SURFACE OPENS ON ITS INSTRUMENT (DESIGN.md). Both
// views are read-and-change surfaces; the switch and the instrument sit directly
// under this hero and the head that carries the switch.
//
// ONE FILLED PILL, AND IT IS THE OTHER VIEW. On the gap view the action is to
// change the roster, so "Edit the roster" switches to it; on the roster view the
// action that follows an edit is reading what it did to the gap. A button and not
// a link: the view is state in the URL, and the head below owns the write.

import type { ReactNode } from 'react';
import { PageHero, type HeroFigure } from '@/components/ui';
import { formatFte, formatSignedFte } from '@/lib/format';
import type { CapacityModel } from '@/features/team/roster/capacityModel';
import type { CockpitModel } from '@/features/team/gap/cockpitModel';
import { TOLERANCE, monthName } from '@/features/team/gap/cockpitModel';
import type { TeamView } from './teamView';

export interface TeamHeroProps {
  cockpit: CockpitModel;
  capacity: CapacityModel;
  view: TeamView;
  onViewChange: (view: TeamView) => void;
  /** The quarter switch (QuarterScope.tsx); it leads the eyebrow row. */
  scope?: ReactNode;
  /** The morph key; undefined until the user first changes quarter. */
  scopeKey?: string;
}

/**
 * 'Jul to Sep · 12 people · 9 skills'. NO LEADING QUARTER: the scope switch that
 * opens this row already says "Q3 2026", and repeating it beside the control
 * would be the same fact twice. The hero is only ever rendered with that switch
 * (the no-skills state has no hero), so the sentence needs no stand-in.
 */
function eyebrowFor(cockpit: CockpitModel, capacity: CapacityModel): string {
  const first = cockpit.totals[0];
  const last = cockpit.totals[cockpit.totals.length - 1];
  const span =
    first && last
      ? `${monthName(first.monthKey).slice(0, 3)} to ${monthName(last.monthKey).slice(0, 3)}`
      : '';
  return [
    span,
    `${capacity.headcount} ${capacity.headcount === 1 ? 'person' : 'people'}`,
    `${cockpit.skillCount} ${cockpit.skillCount === 1 ? 'skill' : 'skills'}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

function figuresFor(cockpit: CockpitModel, capacity: CapacityModel): HeroFigure[] {
  // THE WORST CELL OF A QUARTER WITH NOTHING WRONG IS NOT A FINDING. The ranking
  // holds only cells outside tolerance, so an empty one says so rather than
  // printing a superlative over a set of zeroes.
  // AN UNSTAFFED QUARTER HAS NO WORST CELL EITHER. Its ranking is not empty --
  // every cell is the negative of its own demand -- so without this the hero
  // printed a red "-4.3 FTE" beside "no roster, so no gap to state", the one
  // figure the unstaffed panel below says is not a number.
  const worst = cockpit.unstaffed ? null : (cockpit.ranking[0] ?? null);

  return [
    {
      id: 'team',
      lead: true,
      label: 'Staffed supply',
      value: capacity.empty ? '—' : formatFte(capacity.qAvg),
      unit: 'FTE/mo',
      notes: [
        {
          text: `${capacity.headcount} ${capacity.headcount === 1 ? 'person' : 'people'} on the ${cockpit.quarterKey} roster`,
        },
        {
          text: cockpit.noDemand
            ? 'no demand entered for the quarter'
            : `against ${formatFte(cockpit.avgDemand)} FTE/mo of demand`,
          numeric: true,
        },
      ],
    },
    {
      id: 'net-gap',
      label: 'Net gap',
      value: cockpit.unstaffed ? '—' : formatSignedFte(cockpit.netGap),
      unit: 'FTE/mo',
      notes: [
        {
          text: cockpit.unstaffed
            ? 'no roster, so no gap to state'
            : `${cockpit.outsideBand} of ${cockpit.cellCount} cells outside ±${TOLERANCE}`,
          numeric: true,
        },
      ],
    },
    {
      id: 'worst-cell',
      label: 'Worst cell',
      value: worst ? formatSignedFte(worst.gap) : '—',
      unit: 'FTE',
      negative: worst != null && worst.gap < 0,
      notes: [
        {
          text: worst
            ? `${worst.skillName} in ${monthName(worst.monthKey)}`
            : cockpit.unstaffed
              ? 'no roster, so no cell to rank'
              : 'Nothing outside tolerance this quarter',
        },
      ],
    },
  ];
}

export function TeamHero({
  cockpit,
  capacity,
  view,
  onViewChange,
  scope,
  scopeKey,
}: TeamHeroProps) {
  return (
    <PageHero
      register="compact"
      scope={scope}
      scopeKey={scopeKey}
      eyebrow={eyebrowFor(cockpit, capacity)}
      headline={cockpit.headline}
      lede={cockpit.lede}
      primary={
        view === 'gap'
          ? { label: 'Edit the roster', onClick: () => onViewChange('roster') }
          : { label: 'Read the gap by skill', onClick: () => onViewChange('gap') }
      }
      secondary={{ href: '/demand', label: 'See the demand behind it →' }}
      figures={figuresFor(cockpit, capacity)}
    />
  );
}

export default TeamHero;
