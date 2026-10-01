// The Cockpit's hero: the arrangement is `ui/PageHero`, the SENTENCES are
// this file's, and that split is the whole point of the extraction.
//
// THE HEADLINE IS COMPUTED, NOT WRITTEN. "September is short three skills" is
// a claim about the data and it is derived in cockpitModel.ts, which is also
// where the branch for a clean quarter lives. A hardcoded claim over a live
// grid is the single most dangerous thing this direction could ship, because
// it looks correct in every screenshot ever taken of it. PageHero takes the
// headline as a required prop with no default for exactly that reason.
//
// A WORKING SURFACE OPENS ON ITS INSTRUMENT, so this is the compact register —
// which is PageHero's default and therefore not stated below. The Cockpit is
// read forty times a day and the heatmap is the reason anybody opens it.
//
// Everything else that used to be here — the mesh, the card-not-a-band
// deviation, the no-text zone on the right fifth, the eyebrow's painted-pixel
// contrast argument — moved with the component to components/ui/page.css and
// components/ui/PageHero.tsx. It is not summarised there; it is the same text.

import { PageHero, type HeroFigure } from '@/components/ui';
import { formatFte, formatPercent, formatSignedFte } from '@/lib/format';
import type { CockpitModel } from './cockpitModel';
import { TOLERANCE, monthName } from './cockpitModel';
import { countWord } from '@/lib/words';

export interface CockpitHeroProps {
  model: CockpitModel;
  /** Net gap change vs the previous quarter, or null when there is none. */
  netGapDelta: number | null;
  supplyDelta: number | null;
}

/** 'Q3 2026 · Jul to Sep · 9 skills · 27 cells' */
function eyebrowFor(model: CockpitModel): string {
  const [q, yy] = model.quarterKey.replace('Q', '').split('.');
  const first = model.totals[0];
  const last = model.totals[model.totals.length - 1];
  const span =
    first && last
      ? `${monthName(first.monthKey).slice(0, 3)} to ${monthName(last.monthKey).slice(0, 3)}`
      : '';
  return [
    `Q${q} 20${yy}`,
    span,
    `${model.skillCount} ${model.skillCount === 1 ? 'skill' : 'skills'}`,
    `${model.cellCount} cells`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** 'down 0.8 FTE vs Q2.26' — direction in words, because an arrow is a hue. */
function deltaPhrase(delta: number | null, noun: string): string | null {
  if (delta == null) return null;
  const rounded = Math.round(delta * 100) / 100;
  if (rounded === 0) return `unchanged from the previous quarter`;
  return `${rounded > 0 ? 'up' : 'down'} ${formatFte(Math.abs(rounded))} ${noun} on the previous quarter`;
}

export function CockpitHero({ model, netGapDelta, supplyDelta }: CockpitHeroProps) {
  // THE WORST MONTH OF A QUARTER WITH NOTHING WRONG IS NOT A FINDING. Falling
  // back to `worstMonth` unconditionally printed "October alone / 0 FTE / The
  // quarter's worst month" on an empty quarter — a superlative over a set of
  // zeroes. Found by switching the picker to Q4.26 in the committed seed.
  const focus = model.focusMonth ?? (model.outsideBand > 0 ? model.worstMonth : null);
  const coveredPct =
    model.coverage == null ? null : formatPercent(Math.round(model.coverage * 100) / 100);

  const netGapDeltaPhrase = deltaPhrase(netGapDelta, 'FTE');
  const supplyDeltaPhrase = deltaPhrase(supplyDelta, 'FTE');

  const figures: HeroFigure[] = [
    {
      id: 'net-gap',
      lead: true,
      label: 'Net gap',
      value: model.unstaffed ? '—' : formatSignedFte(model.netGap),
      unit: 'FTE/mo',
      notes: [
        {
          text: model.unstaffed
            ? 'no roster, so no gap to state'
            : `${model.outsideBand} of ${model.cellCount} cells outside ±${TOLERANCE}`,
          numeric: true,
        },
        ...(!model.unstaffed && netGapDeltaPhrase ? [{ text: netGapDeltaPhrase }] : []),
      ],
    },
    {
      id: 'supply',
      label: 'Staffed supply',
      value: formatFte(model.avgSupply),
      unit: 'FTE/mo',
      notes: [
        {
          text: `${model.rosterCount} ${model.rosterCount === 1 ? 'person' : 'people'} on the ${model.quarterKey} roster`,
        },
        ...(supplyDeltaPhrase ? [{ text: supplyDeltaPhrase }] : []),
      ],
    },
    {
      id: 'demand',
      label: 'Demand',
      value: formatFte(model.avgDemand),
      unit: 'FTE/mo',
      notes: [
        {
          text: `${model.projectCount} ${model.projectCount === 1 ? 'project' : 'projects'}${coveredPct ? ` · ${coveredPct} covered` : ''}`,
          numeric: true,
        },
      ],
      meter:
        model.coverage == null
          ? undefined
          : {
              pct: model.coverage * 100,
              tone: model.coverage >= 1 ? 'surplus' : 'deficit',
            },
    },
    {
      id: 'focus-month',
      label: focus ? `${monthName(focus.monthKey)} alone` : 'Worst month',
      value: focus ? formatSignedFte(focus.gap) : '—',
      unit: 'FTE',
      negative: !!focus && focus.gap < 0,
      notes: [
        {
          text:
            focus && model.worstMonth && focus.monthKey === model.worstMonth.monthKey
              ? `The quarter's worst month`
              : focus
                ? `${countWord(focus.shortSkills)} ${focus.shortSkills === 1 ? 'skill' : 'skills'} short, more than any other month`
                : 'Nothing outside tolerance this quarter',
        },
      ],
    },
  ];

  return (
    <PageHero
      eyebrow={eyebrowFor(model)}
      headline={model.headline}
      lede={model.lede}
      // THE ONE FILLED PILL IN THIS BAND. It goes to the roster, because every
      // sentence above is about staffing and the roster is the only screen
      // that can change one.
      primary={{
        href: '/capacity',
        label: model.unstaffed
          ? `Staff ${model.quarterKey}`
          : focus
            ? `Staff ${monthName(focus.monthKey)}`
            : 'Open the roster',
      }}
      secondary={{ href: '/demand', label: 'See the demand behind it →' }}
      figures={figures}
    />
  );
}

export default CockpitHero;
