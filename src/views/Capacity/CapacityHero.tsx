// The Capacity hero: the model's four figures, mapped onto the shared
// `PageHero`.
//
// NO MARKUP OF ITS OWN, and that is the point of the file. The hero landed as
// a primitive in components/ui/ while this view was being written; everything
// here is the argument for which four figures this screen shows and what each
// one's note says, which is this view's business and not the primitive's.
// Nothing is DERIVED here either — the figures read capacityModel.ts.
//
// COMPACT, BECAUSE A WORKING SURFACE OPENS ON ITS INSTRUMENT. DESIGN.md names
// this screen in the compact register, and the instrument is 144 editable
// cells somebody opens to change a number.
//
// THE LEAD FIGURE IS STAFFED SUPPLY AND THE MOCKUP'S IS "SKILLS WITH NOBODY" —
// a deliberate deviation. On a roster where every profile has somebody the
// mockup's lead tile reads "0 of 9", which is a dead figure in the loudest
// slot on the page; and the headline already carries the empty skill when
// there is one. The lead figure is the measure this screen PRODUCES, the way
// the Cockpit's is its net gap.

import { PageHero, type HeroFigure } from '@/components/ui';
import { formatFte } from '@/lib/format';
import type { CapacityModel } from './capacityModel';
import { monthName } from './capacityModel';

export interface CapacityHeroProps {
  model: CapacityModel;
  /** The id of the roster block below, so the one filled pill goes somewhere. */
  rosterAnchor: string;
}

/** 'July · 0.5 under August and September' */
function thinnestNote(model: CapacityModel): string {
  if (model.empty || !model.thinnest || !model.fullest) return 'No roster to measure';
  if (model.flat) return `Every month of ${model.quarterKey} the same`;
  const others = model.totals.filter((t) => t.monthKey !== model.thinnest!.monthKey);
  const diff = formatFte(model.fullest.fte - model.thinnest.fte);
  const names = others.map((t) => monthName(t.monthKey));
  const list =
    names.length === 1
      ? names[0]
      : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${monthName(model.thinnest.monthKey)} · ${diff} under ${list}`;
}

/**
 * What the empty-skills figure says underneath its count.
 *
 * THREE NAMES AND THEN A COUNT, because on an unstaffed quarter EVERY profile
 * is empty: the first render of Q4.26 put all nine skill names into a figure
 * caption and the tile grew to four lines of run-on list. And "nine of nine
 * have nobody" is not nine findings there, it is one — nobody is on the
 * roster — which is what the figure says instead.
 */
function unstaffedNote(model: CapacityModel): string {
  const unstaffed = model.unstaffedSkills;
  if (unstaffed.length === 0) return 'Every profile has somebody on it';
  if (model.empty) return `No roster, so no profile has anybody`;
  const NAMED = 3;
  const names = unstaffed.slice(0, NAMED).map((s) => s.skillName);
  const rest = unstaffed.length - names.length;
  return rest > 0 ? `${names.join(', ')} and ${rest} more` : names.join(', ');
}

function figuresFor(model: CapacityModel): HeroFigure[] {
  const unstaffed = model.unstaffedSkills;
  return [
    {
      id: 'supply',
      lead: true,
      label: 'Staffed supply',
      value: model.empty ? '—' : formatFte(model.qAvg),
      unit: 'FTE/mo',
      notes: [
        {
          text: `${model.headcount} ${model.headcount === 1 ? 'person' : 'people'} on the ${model.quarterKey} roster`,
        },
        ...(model.empty
          ? []
          : [
              {
                text:
                  model.underFull > 0.005
                    ? `${formatFte(model.underFull)} under a full ${model.headcount}`
                    : 'every person full time, every week',
              },
            ]),
      ],
    },
    {
      id: 'skills',
      label: 'Skills with nobody',
      value: unstaffed.length,
      unit: `of ${model.skillCount}`,
      notes: [{ text: unstaffedNote(model) }],
    },
    {
      id: 'thinnest',
      label: 'Thinnest month',
      value: model.thinnest && !model.empty ? formatFte(model.thinnest.fte) : '—',
      unit: 'FTE',
      notes: [{ text: thinnestNote(model) }],
    },
    // AREAS STAYS A FIGURE, and the names are in the note rather than only the
    // count. "Areas staffed 0" beside "Headcount 15" is the contradiction this
    // view shipped for real; a count a reader can check against the section
    // heads below cannot produce it quietly.
    {
      id: 'areas',
      label: 'Areas staffed',
      value: model.areas.length,
      notes: [
        {
          text:
            model.areas.length === 0
              ? `Nobody is on ${model.quarterKey}`
              : model.areas.map((a) => `${a.area} ${formatFte(a.qAvg)}`).join(' · '),
        },
      ],
    },
  ];
}

export function CapacityHero({ model, rosterAnchor }: CapacityHeroProps) {
  return (
    <PageHero
      register="compact"
      eyebrow={model.eyebrow}
      headline={model.headline}
      lede={model.lede}
      // THE ONE FILLED PILL IN THIS BAND, and it points at the only thing on
      // this page that changes the roster. An in-page anchor rather than a
      // route: the roster is 800px below on this very screen, and sending a
      // reader to another view to come back would be a worse answer.
      primary={{
        label: model.empty ? `Staff ${model.quarterKey}` : 'Open the roster',
        href: `#${rosterAnchor}`,
      }}
      secondary={{ label: 'See what the quarter demands →', href: '/' }}
      figures={figuresFor(model)}
    />
  );
}

export default CapacityHero;
