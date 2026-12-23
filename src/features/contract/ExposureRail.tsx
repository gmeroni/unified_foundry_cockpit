// The rail: everything running outside the contract, worst first, on the
// inverse surface. The fourth table on this page, and it foots like the other
// three.
//
// RECLAIMED WIDTH BECOMES A SECOND REGION. `.layout` puts the ask beside the
// two ledgers from 1400 instead of under them, which is where the ultrawide
// dividend on this screen comes from — not a wider table. Five quarters and a
// total do not want 1800px of measure.
//
// BOTH BARS ARE A SHARE OF THE EXPOSURE, NOT OF EACH OTHER, and neither
// reaches the end of its track. tokens.css warns that the deficit fill on the
// inverse surface "has no margin" and only reads as a measurement while the
// track behind it is still visible; a 100%-wide bar in that pink is the one
// place this direction breaks, and scaling the largest of several figures to
// full width is exactly how you would get there by accident.
//
// THE UNIT IS THE PROJECT-QUARTER AND NOT THE QUARTER. The mockup ranks
// quarters because its contract ends on a date and every project stops with
// it; that is one dataset's shape. A Work Order is raised against projects, so
// the unit that survives both shapes is the project-quarter — and the quarter
// chip strip in the band above already carries the by-quarter story.

import Link from 'next/link';
import { formatMoney } from '@/lib/format';
import type { ContractModel } from './contractModel';

export interface ExposureRailProps {
  model: ContractModel;
}

export function ExposureRail({ model }: ExposureRailProps) {
  const basisWord = model.exposureBasis === 'cost' ? 'internal cost' : 'client estimate';

  return (
    <div className="layout__rail">
      <section className="rail" aria-labelledby="ct-rail-h">
        <h2 className="rail__h" id="ct-rail-h">
          {model.railTitle}
        </h2>
        <p className="rail__p">{model.railP}</p>

        {model.asks.length > 0 ? (
          // eslint-disable-next-line jsx-a11y/no-redundant-roles -- list-style:none drops list semantics in Safari
          <ol className="ct-ask" role="list">
            {model.asks.map((a) => (
              <li className="ct-ask__r" key={a.key}>
                <span className="ct-ask__n">{a.projectName}</span>
                <span className="ct-ask__v num">{formatMoney(a.amount)}</span>
                <span className="meter meter--deficit ct-ask__b" aria-hidden="true">
                  <span
                    className="meter__seg"
                    style={{ width: `${Math.max(4, Math.round(a.share * 100))}%` }}
                  />
                </span>
                <span className="ct-ask__m">
                  {a.quarterKey} · {Math.round(a.share * 100)}% of everything unsigned
                </span>
              </li>
            ))}
          </ol>
        ) : null}

        {/* THE FOOTING LINE, OUTSIDE THE <ol>. A total is not one more item of
            the list it totals, and a screen reader counting "item 3 of 3" over
            a sum is the kind of small lie this screen is about. */}
        {model.asks.length > 0 && (
          <div className="ct-ask__total">
            <span className="ct-ask__n">Unsigned, all in</span>
            <span className="ct-ask__v num">{formatMoney(model.exposure)}</span>
          </div>
        )}

        <p className="rail__note">{model.railNote}</p>
        <p className="ct-rail__basis">
          Measured at {basisWord}. {model.railFoot}
        </p>
        <Link className="ui-btn ui-btn--primary rail__cta" href="/demand">
          {model.ctaLabel}
        </Link>
      </section>
    </div>
  );
}

export default ExposureRail;
