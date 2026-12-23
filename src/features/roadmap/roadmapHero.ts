// The Roadmap hero's four figures, as data.
//
// A FUNCTION AND NOT A COMPONENT, for the reason features/contract/contractHero.ts
// gives: `PageHero` already is the component, and what belongs here is only the
// decisions that are this screen's — which four figures, in which order, which
// one leads, and what each note says.
//
// THE LEAD FIGURE IS A DATE AND NOT A SUM, and that is the mockup's one claim
// this screen cannot make. See roadmapRead.ts's header: the only € the Roadmap
// has access to is `Project.clientEstimate`, which is null on the whole
// committed seed, so "€639,600 priced past the cut-off" renders as "€0" over a
// field showing nine uncovered quarters. The date the cover ends is the fact
// this screen measures and is the fact the field draws as a line; the money
// lives on /contract, which the hero's secondary link points at.
//
// NO METER ON THE LEAD. `HeroFigure.meter` is a proportion and "cover ends
// Dec 26" is not one. The two figures that ARE proportions carry it.

import type { HeroFigure } from '@/components/ui';
import { plural } from '@/lib/words';
import type { RoadmapRead } from './roadmapRead';

/** A part of a whole, 0..100, clamped, and 0 when the whole is zero. */
export const sharePct = (part: number, whole: number): number =>
  whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0;

export function heroFigures(read: RoadmapRead): HeroFigure[] {
  const {
    quarterCount,
    contractedCount,
    pastCutCount,
    projectsPastCut,
    projectCount,
    lastContracted,
    coverEndsMonth,
    cutIndex,
    monthCount,
  } = read;

  const covered = Math.round(sharePct(contractedCount, quarterCount));
  const exposed = Math.round(sharePct(pastCutCount, quarterCount));

  return [
    {
      id: 'cover-ends',
      lead: true,
      label: 'Contract cover ends',
      value: lastContracted === null ? 'Not yet' : coverEndsMonth,
      notes: [
        {
          text:
            lastContracted === null
              ? 'No Work Order reaches this horizon'
              : cutIndex === null
                ? `${lastContracted} · the end of the drawn horizon`
                : `${lastContracted} · month ${cutIndex} of ${monthCount}`,
          numeric: lastContracted !== null,
        },
      ],
    },
    {
      id: 'on-a-wo',
      label: 'On a Work Order',
      value: String(contractedCount),
      unit: `of ${quarterCount}`,
      notes: [
        {
          text: `project-${plural(quarterCount, 'quarter')} · ${covered}%`,
          numeric: true,
        },
      ],
      ...(quarterCount > 0 ? { meter: { pct: sharePct(contractedCount, quarterCount) } } : {}),
    },
    {
      id: 'past-the-cut',
      label: 'Past the cut-off',
      value: String(pastCutCount),
      // THE SIGN IS THE OTHER CHANNEL, and only when there is something to
      // sign: a zero past the cut-off is a clean horizon, not a shortfall, and
      // reddening it would be the screen asserting a problem it has not found.
      negative: pastCutCount > 0,
      notes: [
        {
          text:
            pastCutCount === 0
              ? 'Nothing runs past the contract'
              : `project-${plural(pastCutCount, 'quarter')} · ${exposed}% of the horizon`,
          numeric: pastCutCount > 0,
        },
      ],
      // NO TRACK WHEN THE SHARE IS ZERO, and that is a rendering fact rather
      // than a taste: `.meter__seg` has a minimum presence, so a 0% deficit
      // bar draws as a pink nub at the left of an empty track — which reads as
      // "a very small amount" on the one figure whose whole message is "none".
      // An absent meter says nothing; a 0% meter says something false.
      ...(quarterCount > 0 && pastCutCount > 0
        ? { meter: { pct: sharePct(pastCutCount, quarterCount), tone: 'deficit' as const } }
        : {}),
    },
    {
      id: 'projects-crossing',
      label: 'Projects that cross it',
      value: String(projectsPastCut),
      unit: `of ${projectCount}`,
      notes: [
        {
          text:
            projectsPastCut === 0
              ? 'Every horizon ends inside the contract'
              : `${plural(projectsPastCut, 'carries', 'carry')} effort past the same date`,
        },
      ],
    },
  ];
}
