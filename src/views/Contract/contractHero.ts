// The hero's four figures, as data.
//
// A FUNCTION AND NOT A COMPONENT, because `PageHero` already is the component.
// What was view-local markup is now a `HeroFigure[]`, which is the shared
// API's own shape — so this file holds only the decisions that are this
// screen's: which four figures, in which order, which one is the lead, and
// what each note says.
//
// THE FOURTH FIGURE IS THE WHOLE POINT. Three of them are the official ledger
// — portfolio = contracted + pipeline, all three at client estimate. The
// fourth is the internal FTE × rate cost of the same work. The old hero had
// the first three and the funding table 500px below it had the fourth, with
// nothing in between saying they were different measurements, which on the
// committed seed meant a 56px "€0" above a €618,480 table. Both figures were
// right; the page was not.
//
// NO HATCH IN THE HERO, AND THAT IS A CONCESSION TO THE SHARED API RATHER THAN
// A CHANGE OF MIND. `HeroFigure.meter` is a single-segment `.meter` with a
// semantic tone, which is the right primitive for "how much of this is
// covered" and cannot draw the two-segment hatched split the mockup puts here.
// Inventing a second bar shape in the shared component for one screen is worse
// than losing the mark in one of the four places it appears: the hatch is
// still on the quarter strip, on both ledger share bars and in the legend that
// teaches it, which is where a reader meets it beside the figures it qualifies.

import { formatMoney } from '@/lib/format';
import type { HeroFigure } from '@/components/ui';
import type { ContractModel } from './contractModel';

/** A part of a whole, 0..100, clamped, and 0 when the whole is zero. */
export const sharePct = (part: number, whole: number): number =>
  whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0;

export function heroFigures(model: ContractModel): HeroFigure[] {
  const hasOfficial = model.portfolio > 0;
  const hasCost = model.costTotal > 0;
  const covered = Math.round(sharePct(model.costContracted, model.costTotal));

  return [
    {
      id: 'portfolio',
      lead: true,
      label: 'Total portfolio',
      value: formatMoney(model.portfolio),
      notes: [
        {
          text: `Client estimate · ${model.projectCount} ${model.projectCount === 1 ? 'project' : 'projects'}`,
        },
      ],
    },
    {
      id: 'contracted',
      label: 'Contracted',
      value: formatMoney(model.contracted),
      notes: [
        {
          text: `${model.woCount} ${model.woCount === 1 ? 'Work Order' : 'Work Orders'}${
            hasOfficial ? ` · ${Math.round(sharePct(model.contracted, model.portfolio))}%` : ''
          }`,
        },
      ],
      ...(hasOfficial ? { meter: { pct: sharePct(model.contracted, model.portfolio) } } : {}),
    },
    {
      id: 'pipeline',
      label: 'Pipeline — net',
      value: formatMoney(model.netPipeline),
      // THE SIGN IS THE OTHER CHANNEL, and it is only a deficit when there is
      // one: an unsigned €0 is not a shortfall, it is an empty column, and
      // colouring it red would be the screen asserting a problem it has not
      // measured.
      negative: model.netPipeline > 0,
      notes: [
        {
          text: `Priced, on no Work Order${
            hasOfficial ? ` · ${Math.round(sharePct(model.netPipeline, model.portfolio))}%` : ''
          }`,
        },
      ],
      ...(hasOfficial
        ? { meter: { pct: sharePct(model.netPipeline, model.portfolio), tone: 'deficit' as const } }
        : {}),
    },
    {
      id: 'cost',
      label: 'Internal cost',
      value: formatMoney(model.costTotal),
      notes: [
        {
          text: hasCost
            ? `FTE × rate · ${covered}% on a Work Order`
            : 'FTE × rate · nothing costed yet',
        },
      ],
      ...(hasCost ? { meter: { pct: covered } } : {}),
    },
  ];
}
