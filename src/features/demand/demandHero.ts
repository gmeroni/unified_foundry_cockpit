// The hero's four figures, built from the model and nothing else.
//
// A SEPARATE FILE FOR THE SAME REASON features/contract/contractHero.ts IS ONE:
// the figure strip is a long literal, it is the part a reviewer most wants to
// read against the mockup, and burying it in the view's JSX is how a fifth
// figure gets added and the 2×2 grid quietly becomes a ragged 2+2+1.
//
// FOUR, AND THE SPLIT IS ON THE COST BASIS. design/mockups/03-estimates-stripi
// draws Quarter estimate · On a Work Order · Estimated, unsigned · Demand
// created, and splits the ESTIMATE between the last two. That does not survive
// real data: the Work Order is recorded per project-quarter and the client
// estimate is one manual total per project, so there is no estimate figure to
// split per quarter that means anything — and on the committed seed the
// estimate is zero end to end, which would render the mockup's second and
// third tiles as "€0, 0% of the estimate" and "€0, 0 projects" beside a
// €618,480 cost the page does not mention. demandModel.ts has the full
// argument. So the two middle tiles name their basis and the fourth is the
// cost with no Work Order behind it.
//
// DEMAND LOST ITS TILE AND MOVED INTO THE LEDE AND THE RAIL. "14.3 FTE/mo"
// beside three euro figures invites the reader to divide one by the other, and
// the quotient means nothing. The rail ranks it and the heatmap at the foot of
// the page spends a whole instrument on it.
//
// NO HATCH IN THE HERO, and the reason is Contract's rather than a new one —
// features/contract/contractHero.ts has it in full. `HeroFigure.meter` is a
// single-segment `.meter` with a semantic tone and cannot draw the two-segment
// hatched split; inventing a second bar shape in a shared component for one
// screen is worse than losing the mark where the reader meets it beside the
// figure it qualifies. The hatch is on the ledger's share bar in the band.

import type { HeroFigure } from '@/components/ui';
import { formatMoney } from '@/lib/format';
import { plural } from '@/lib/words';
import { unsignedNote, type DemandModel } from './demandModel';

export function heroFigures(model: DemandModel): HeroFigure[] {
  const covered = Math.round(model.coveredShare * 100);
  // A 0%-wide bar under a €0 figure is the screen asserting a measurement it
  // has not made. Contract gates its meters the same way and for the same
  // reason: an empty column is not a shortfall.
  const hasCost = model.costTotal > 0;

  return [
    {
      id: 'estimate',
      lead: true,
      label: 'Quarter estimate',
      value: formatMoney(model.estimate),
      notes: [
        {
          text:
            model.inView === 0
              ? 'No project in view'
              : `${model.priced} of ${model.inView} ${plural(model.inView, 'project')} priced`,
          numeric: true,
        },
      ],
    },
    {
      id: 'cost',
      label: 'Internal cost',
      value: formatMoney(model.costTotal),
      notes: [{ text: 'FTE × rate, this quarter' }],
    },
    {
      id: 'covered',
      label: 'On a Work Order',
      value: formatMoney(model.onWorkOrder),
      notes: [
        {
          text:
            model.costTotal > 0
              ? `${covered}% of the cost · ${model.workOrders} ${plural(model.workOrders, 'work order')}`
              : 'Nothing to cover',
          numeric: true,
        },
      ],
      ...(hasCost ? { meter: { pct: covered, tone: 'brand' as const } } : {}),
    },
    {
      id: 'unsigned',
      label: 'Not on a Work Order',
      value: formatMoney(model.unsigned),
      // RED ONLY WHEN THERE IS SOMETHING TO BE RED ABOUT. An unsigned €0 is
      // not a shortfall, it is an empty column, and colouring it is the screen
      // asserting a problem it has not measured. Same rule Contract's pipeline
      // tile states.
      negative: model.unsigned > 0,
      notes: [{ text: unsignedNote(model) }],
      ...(hasCost
        ? { meter: { pct: Math.round(model.unsignedShare * 100), tone: 'deficit' as const } }
        : {}),
    },
  ];
}
