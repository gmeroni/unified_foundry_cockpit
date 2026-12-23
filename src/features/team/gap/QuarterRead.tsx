// The quarter in one small table: the argument for why the heatmap beside it
// looks the way it does, set as a card at the top of the rail.
//
// THIS WAS A FULL-WIDTH BAND AND IS A CARD NOW. The band — claim and note on the
// left, a seven-column table on the right — sat between the hero and the
// heatmap, which put the instrument a screen below the fold on the page that
// also has to hold a roster. DESIGN.md: a working surface opens on its
// instrument. The compact form keeps what the table is FOR and drops what only a
// full-width band could afford:
//
//   * the "share of demand covered" column with its three meters. Coverage is a
//     row now (Covered), in the same month columns as everything else, so the
//     four rows read against one set of headers instead of two grids stitched
//     together;
//   * the band's note. It restates the first and last month of the table under
//     it, and the hero's lede already carries the quarter's argument.
//
// EVERY COLUMN FOOTS, AND THE CAPTION SAYS SO, because that is the only thing
// that makes the heatmap trustworthy: supply minus demand is the gap, and the
// months average to the quarter. A reader who can check one arithmetic claim on
// a screen stops auditing the rest of it. The sentence is in the card rather
// than in a shared component, because only this view knows what its own columns
// do.
//
// THE RAIL IS 400px, so the card is one label column and four figure columns at
// `--fs-sm` with tight padding (`.qr--rail`, cockpit.css). A fifth month column
// does not exist: a quarter is three months, and the model's `totals` is the
// only place that is decided.

import { formatFte, formatPercent, formatSignedFte } from '@/lib/format';
import type { CockpitModel } from './cockpitModel';
import { TOLERANCE } from './cockpitModel';

export interface QuarterReadProps {
  model: CockpitModel;
}

const toneClass = (gap: number): string => {
  if (gap < -TOLERANCE) return 'qr__neg';
  if (gap > TOLERANCE) return 'qr__pos';
  return '';
};

const coverText = (cover: number | null): string =>
  cover == null ? '—' : formatPercent(Math.round(cover * 100) / 100);

export function QuarterRead({ model }: QuarterReadProps) {
  const { totals } = model;

  return (
    <section className="card qr-card qr-card--rail" aria-labelledby="qr-h">
      <h2 className="qr-card__h" id="qr-h">
        {model.bandClaim}
      </h2>
      <table className="num qr qr--rail">
        <caption className="qr__cap">{model.quarterKey} supply, demand and gap, by month</caption>
        <thead>
          <tr>
            <th scope="col">FTE</th>
            {totals.map((t) => (
              <th key={t.monthKey} scope="col">
                {t.label}
              </th>
            ))}
            <th scope="col">Avg</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Demand</th>
            {totals.map((t) => (
              <td key={t.monthKey}>{formatFte(t.demand)}</td>
            ))}
            <td>{formatFte(model.avgDemand)}</td>
          </tr>
          <tr>
            <th scope="row">Supply</th>
            {totals.map((t) => (
              <td key={t.monthKey}>{formatFte(t.supply)}</td>
            ))}
            <td>{formatFte(model.avgSupply)}</td>
          </tr>
          <tr>
            <th scope="row">Gap</th>
            {totals.map((t) => (
              <td key={t.monthKey} className={toneClass(t.gap)}>
                {formatSignedFte(t.gap)}
              </td>
            ))}
            <td className={toneClass(model.netGap)}>{formatSignedFte(model.netGap)}</td>
          </tr>
          <tr>
            <th scope="row">Covered</th>
            {totals.map((t) => (
              <td key={t.monthKey}>{coverText(t.cover)}</td>
            ))}
            <td>{coverText(model.coverage)}</td>
          </tr>
        </tbody>
      </table>
      <p className="qr__foot">
        Every column foots: supply minus demand is the gap. FTE is a monthly rate, so the quarter
        averages the months rather than summing them.
      </p>
    </section>
  );
}

export default QuarterRead;
