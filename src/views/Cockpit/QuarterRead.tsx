// The soft band between the hero and the instrument: the quarter in nine
// numbers, and the argument for why the heatmap below looks the way it does.
//
// PRODUCT LANGUAGE, THE MOMENT A FIGURE APPEARS. The claim and the prose on
// the left are still marketing voice — they are persuading. The card on the
// right is a table, and every rule about tables applies to it: tabular
// figures, a keyline, no tint that is not semantic.
//
// EVERY COLUMN FOOTS, and the caption says so, because that is the only thing
// that makes the heatmap below trustworthy: supply minus demand is the gap,
// and the three months average to the quarter. A reader who can check one
// arithmetic claim on a screen stops auditing the rest of it.
//
// THE BAND'S OWN GROUND IS THE PAGE, deliberately. stripi.css recesses this
// band to --canvas-soft; in this palette --c-surface-2 and --c-bg are the same
// value (tokens.css says so in as many words — the page took the band ground
// when a white-on-white card turned out to export as no card at all), so a
// fill here is a no-op and the hairlines above and below are what separate it.
// Drawn as hairlines rather than as a fill that does nothing.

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

export function QuarterRead({ model }: QuarterReadProps) {
  const { totals } = model;

  return (
    <section className="band band--soft cockpit-inset" aria-labelledby="qr-h">
      <div className="band__cols">
        <div>
          <h2 className="band__h" id="qr-h">
            {model.bandClaim}
          </h2>
          <p className="band__d">{model.bandNote}</p>
        </div>

        <div className="card qr-card">
          <table className="num qr">
            <caption className="qr__cap">
              {model.quarterKey} supply, demand and gap, by month
            </caption>
            <thead>
              <tr>
                <th scope="col">{model.quarterKey}</th>
                {totals.map((t) => (
                  <th key={t.monthKey} scope="col">
                    {t.label}
                  </th>
                ))}
                <th scope="col">Q average</th>
                <th scope="col" className="qr__cover-col">
                  Share of demand covered
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Demand</th>
                {totals.map((t) => (
                  <td key={t.monthKey}>{formatFte(t.demand)}</td>
                ))}
                <td>{formatFte(model.avgDemand)}</td>
                <td rowSpan={3} className="qr__cover-cell">
                  {totals.map((t) => (
                    <span className="qr__row" key={t.monthKey}>
                      <span className="qr__row-k">{t.label}</span>
                      <span
                        className={`meter${
                          t.cover == null
                            ? ''
                            : t.gap < -TOLERANCE
                              ? ' meter--deficit'
                              : t.gap > TOLERANCE
                                ? ' meter--surplus'
                                : ''
                        }`}
                      >
                        <span
                          className="meter__seg"
                          style={{
                            width: `${t.cover == null ? 0 : Math.min(100, Math.round(t.cover * 100))}%`,
                          }}
                        />
                      </span>
                      <span className="qr__row-v num">
                        {t.cover == null ? '—' : formatPercent(Math.round(t.cover * 100) / 100)}
                      </span>
                    </span>
                  ))}
                </td>
              </tr>
              <tr>
                <th scope="row">Staffed supply</th>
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
            </tbody>
          </table>
          <p className="qr__foot">
            Every column foots: supply minus demand is the gap, and the three months average to the
            quarter. FTE is a monthly rate, so it averages across months rather than summing.
          </p>
        </div>
      </div>
    </section>
  );
}

export default QuarterRead;
