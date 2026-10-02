// The rail: which skills this quarter's estimates lean on, heaviest first, on
// the inverse surface.
//
// WHAT REPLACED, AND WHY IT IS NOT THE DRAWER. The demand roll-up used to live
// in a `SummaryDrawer` docked to the bottom of the page: a slim handle teasing
// one average, with the grid behind an `inert` body that starts closed. The
// Cockpit dropped its own gap/demand toggle on the stated grounds that "the
// sequential demand heatmap still lives in Demand where it answers that
// screen's question" — and that was not true of a closed drawer. It is true of
// a rail you cannot scroll away from and a full instrument at the foot of the
// page.
//
// A RAIL AND NOT A WIDER GRID. Reclaimed width becomes a second region. The
// rail is 400px, which the heatmap would not fit in — a 200px skill column
// plus three months plus an average needs the content column — so the two
// halves of the demand story split by the question they answer rather than by
// the space available: WHICH skills here, WHEN over there. That is the same
// division the Cockpit makes between ShortfallRail and GapHeatmap, over a
// different measure.
//
// THE RAIL IS WHAT MAKES THE EDIT VISIBLE. This page is where somebody types
// FTE into a grid; the consequence of typing it is a skill getting heavier.
// Sticky, beside the cards, is the only arrangement where the cause and the
// effect are on screen together — and `.layout > aside { align-self: stretch }`
// is what gives it somewhere to travel. A full-page screenshot cannot tell an
// inert sticky rail from a working one; scroll it.
//
// NO SUPPLY FIGURE ANYWHERE ON THIS CARD. The mockup's rail is a Need / Have /
// Gap table, which is the Cockpit's instrument drawn a second time on another
// screen — exactly the duplication the Cockpit's own removal was about. This
// rail is demand and only demand, and the pill at the foot is the link to the
// screen that owns the comparison.

// NO SPARKLINE PER ROW, AND IT WAS BUILT AND THEN MEASURED OUT. The shared
// `Sparkline` with `tolerance={null}` is the right primitive for a series with
// no band to be inside or outside of, and a shared y-domain across the ranked
// set would have answered "which of these is ramping". It cost 34px a row and
// took the rail to 1113px at 1920×1080 — 33px TALLER THAN THE VIEWPORT, which
// for a sticky box means its own note and its own CTA are unreachable at every
// scroll position. Three months is also the case a sparkline earns least: the
// three figures printed beside it on `dm-rank__m` ARE the shape, which is the
// same condition that would have made the svg `aria-hidden` honest. The rail
// is 700px now and fits with room.

import Link from 'next/link';
import { monthLabel } from '@/engine';
import { formatFte } from '@/lib/format';
import { RAIL_ROWS, type DemandModel } from './demandModel';

export interface DemandRailProps {
  model: DemandModel;
}

export function DemandRail({ model }: DemandRailProps) {
  const rows = model.demandRows.slice(0, RAIL_ROWS);

  return (
    <div className="layout__rail dm-rail__dock">
      <section className="rail dm-rail" aria-labelledby="dm-rail-h">
        <h2 className="rail__h" id="dm-rail-h">
          {model.railTitle}
        </h2>
        <p className="rail__p">{model.railP}</p>

        {rows.length > 0 ? (
          <ol className="rank dm-rank">
            {rows.map((row, i) => (
              <li className="rank__r" key={row.skillId}>
                <span className="rank__i num" aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span className="rank__n">{row.skillName}</span>
                <span className="rank__v num">{formatFte(row.avg)}</span>
                <span className="meter rank__b" aria-hidden="true">
                  <span
                    className="meter__seg"
                    style={{ width: `${Math.max(4, Math.round(row.share * 100))}%` }}
                  />
                </span>
                {/* THE THREE FIGURES ARE THE SHAPE. See the header: this line
                    is what a sparkline would have drawn, and it is also what
                    would have licensed the sparkline being aria-hidden. */}
                <span className="rank__m dm-rank__m">
                  FTE a month ·{' '}
                  {model.months.map((m, j) => (
                    <span key={m}>
                      {j > 0 ? ' · ' : ''}
                      {monthLabel(m)} <span className="num">{formatFte(row.byMonth[j] ?? 0)}</span>
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ol>
        ) : null}

        <p className="rail__note">{model.railNote}</p>
        <Link className="ui-btn ui-btn--primary rail__cta" href="/cockpit">
          {model.railCta}
        </Link>
      </section>
    </div>
  );
}

export default DemandRail;
