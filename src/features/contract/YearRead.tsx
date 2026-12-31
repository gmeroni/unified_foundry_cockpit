// The year band: the contract by calendar year, directly above the quarter
// ledger it sums.
//
// THE QUESTION THIS ANSWERS IS THE ONE PEOPLE ACTUALLY ASK. "What did we
// contract for 26, and what is still open for 27" used to mean adding quarter
// cells by hand, and the hand-sum came out short: a lump-sum Work Order (value,
// no project behind it) sat in the quarter ledger's Total column and in no
// quarter. The model now places those by their term, and whatever it cannot
// place is a No year row with the codes named, so the rows foot to the
// banner's portfolio on any store.
//
// YEARS ARE ROWS, NOT COLUMNS. The quarter ledger below reads across time; this
// reads down it, one year a line, so each row can carry its OWN split bar. That
// is a different statement from the quarter ledger's one shared bar: there the
// bar belongs to the pair of rows, here each year is a whole with two parts.
//
// FULL EURO, NOT THOUSANDS. Three rows have the room, and a year total is a
// figure somebody will quote in a meeting; it should be the figure, not a
// figure the reader has to scale.
//
// NOTHING IS DERIVED HERE. The rows, the residual, the percentages and every
// sentence come from contractModel.ts and are pinned in contractModel.test.ts.

import { Band } from '@/components/ui';
import { formatMoney } from '@/lib/format';
import { signedPct, type ContractModel } from './contractModel';

export interface YearReadProps {
  model: ContractModel;
}

/** A part of a whole as a 0..100 width, and 0 when the whole is zero. */
const pctOf = (part: number, whole: number): number =>
  whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0;

interface RowProps {
  label: string;
  sub?: string;
  contracted: number;
  pipeline: number;
  total: number;
}

/** The bar and its reading: the share signed, in words when it is exact. */
function Split({ contracted, pipeline }: { contracted: number; pipeline: number }) {
  const c = Math.max(0, contracted);
  const p = Math.max(0, pipeline);
  const pct = signedPct(contracted, pipeline);
  return (
    <span className="ct-yr__split">
      <span className="ct-bar" aria-hidden="true">
        <i style={{ width: `${pctOf(c, c + p)}%` }} />
        <i className="ct-bar__pipe" style={{ width: `${pctOf(p, c + p)}%` }} />
      </span>
      <span className="ct-yr__pct">
        {pct === null ? <span className="ct-nil">Nothing</span> : `${pct}% signed`}
      </span>
    </span>
  );
}

function Row({ label, sub, contracted, pipeline, total }: RowProps) {
  return (
    <tr>
      <th scope="row">
        {label}
        {sub ? <span className="ct-yr__sub">{sub}</span> : null}
      </th>
      <td>{formatMoney(contracted)}</td>
      <td className={pipeline >= 0.5 ? 'ct-neg' : undefined}>{formatMoney(pipeline)}</td>
      <td>{formatMoney(total)}</td>
      <td className="ct-yr__share">
        <Split contracted={contracted} pipeline={pipeline} />
      </td>
    </tr>
  );
}

export function YearRead({ model }: YearReadProps) {
  const { years, noYear } = model;
  return (
    <Band
      headingId="ct-year-h"
      claim={model.yearClaim}
      note={model.yearNote}
      figures={
        <div
          className="card ct-card"
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scroll region must be focusable so a keyboard user can scroll it
          tabIndex={0}
          role="region"
          aria-label="Contract year ledger"
        >
          <table className="num ct-led ct-yr">
            <caption className="ct-led__cap">
              <span className="ct-led__capin">
                The contract by year, at client estimate
                <span className="ct-led__unit">Calendar years</span>
              </span>
            </caption>
            <thead>
              <tr>
                <th scope="col">Year</th>
                <th scope="col">Contracted</th>
                <th scope="col">Pipeline — net</th>
                <th scope="col">Total</th>
                <th scope="col" className="ct-yr__sharecol">
                  Signed
                </th>
              </tr>
            </thead>
            <tbody>
              {years.map((y) => (
                <Row
                  key={y.fiscalYear}
                  label={y.label}
                  sub={
                    y.lumpSumCodes.length > 0
                      ? `incl. ${y.lumpSumCodes.join(', ')} by term`
                      : undefined
                  }
                  contracted={y.contracted}
                  pipeline={y.pipeline}
                  total={y.total}
                />
              ))}
              {noYear ? (
                <Row
                  label="No year"
                  sub={noYear.codes.length > 0 ? `${noYear.codes.join(', ')}, no term` : undefined}
                  contracted={noYear.contracted}
                  pipeline={noYear.pipeline}
                  total={noYear.total}
                />
              ) : null}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Total portfolio</th>
                <td>{formatMoney(model.contracted)}</td>
                <td>{formatMoney(model.netPipeline)}</td>
                <td>{formatMoney(model.portfolio)}</td>
                <td className="ct-yr__share">
                  <Split contracted={model.contracted} pipeline={model.netPipeline} />
                </td>
              </tr>
            </tfoot>
          </table>
          <p className="ct-cap">{model.yearCap}</p>
        </div>
      }
    />
  );
}

export default YearRead;
