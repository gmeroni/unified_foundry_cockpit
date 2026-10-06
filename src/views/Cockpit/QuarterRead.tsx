// The quarter in nine numbers: the argument for why the heatmap below looks
// the way it does. The band is `ui/Band`; the table is this view's.
//
// EVERY COLUMN FOOTS, AND THE CAPTION SAYS SO, because that is the only thing
// that makes the heatmap below trustworthy: supply minus demand is the gap,
// and the three months average to the quarter. A reader who can check one
// arithmetic claim on a screen stops auditing the rest of it. The caption is
// in the card rather than in Band, because only this view knows what its own
// columns do.
//
// The band's other arguments — product language the moment a figure appears,
// and why the soft band is hairlines rather than a fill that is a no-op in
// this palette — moved with the component to components/ui/Band.tsx and
// components/ui/page.css.

import { Band } from '@/components/ui';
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
    <Band
      headingId="qr-h"
      claim={model.bandClaim}
      note={model.bandNote}
      figures={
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
      }
    />
  );
}

export default QuarterRead;
