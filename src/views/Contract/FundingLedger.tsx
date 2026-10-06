// The funding breakdown: the one place in the product where a funding source
// is a COLOUR.
//
// It earns the four categorical hues because here funding is ALONE and
// LEGENDED — there is no state hue anywhere on this table, so a reader never
// has to decide whether a colour means "EOS Growth" or "short". Everywhere
// else in the app a funding source is the two-letter code in a `.chip`, and
// the code is on this table too, beside the swatch, so the mapping is taught
// here and read everywhere.
//
// THE SWATCH IS THE FIRST COLUMN AND THE BAR IS THE LAST, both drawing the
// row's own hue. They are the same decision twice on purpose: the swatch is
// the key, the bar is the measurement, and a `--c-fund-*` is tuned to clear
// 3:1 as a non-text graphic on both grounds — which is the threshold a bar
// owes, not the 4.5 a label owes. No figure on this table is coloured.
//
// WHERE THE CHARTS WENT. The previous version drew a four-segment stacked bar
// above a list of the same four numbers, then a second grid when you toggled
// "split by quarter", then an accordion per source. A proportion of a whole is
// one table whose first column is the swatch; nothing was lost but chrome.
//
// COST BASIS, AND THE CAPTION SAYS SO. A funding source pays for WORK, so this
// splits the internal FTE × rate cost — the same €618,480 the cost ledger in
// the band above foots to. It has always been the cost basis; it has never
// said so, which is half of why the old screen read as two unrelated pages.

import { SectionHead } from '@/components/ui';
import { formatMoney } from '@/lib/format';
import type { ContractModel } from './contractModel';

export interface FundingLedgerProps {
  model: ContractModel;
}

export function FundingLedger({ model }: FundingLedgerProps) {
  const { funding, fundingTotal } = model;

  return (
    <section className="ct-sect" aria-labelledby="ct-fund-h">
      <SectionHead
        id="ct-fund-h"
        title="Funding"
        note={
          <>
            <span className="ct-sect__c num">
              {funding.filter((f) => f.amount > 0).length} sources · {formatMoney(fundingTotal)}
            </span>
            {model.fundClaim}
          </>
        }
      />

      <div className="card ct-card">
        <table className="num ct-led ct-fund">
          <caption className="ct-led__cap">
            <span className="ct-led__capin">
              The internal cost of every live project, by the budget that pays for it.
            </span>
          </caption>
          <thead>
            <tr>
              <th scope="col" className="ct-fund__sw" aria-label="Colour" />
              <th scope="col">Funding source</th>
              <th scope="col">Code</th>
              <th scope="col">Projects</th>
              <th scope="col">Amount</th>
              <th scope="col" className="ct-fund__sharecol">
                Share of the portfolio
              </th>
            </tr>
          </thead>
          <tbody>
            {funding.map((f) => (
              <tr key={f.source}>
                <td className={`ct-fund__sw fund--${f.mod}`}>
                  <i aria-hidden="true" />
                </td>
                <th scope="row">{f.source}</th>
                <td>
                  <span className={`chip chip--${f.mod}`}>{f.code}</span>
                </td>
                <td>{f.projectCount}</td>
                <td>{formatMoney(f.amount)}</td>
                <td>
                  {f.share.toFixed(1)}%
                  <span className={`ct-bar ct-bar--fund fund--${f.mod}`} aria-hidden="true">
                    <i style={{ width: `${f.share}%` }} />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td className="ct-fund__sw" />
              <th scope="row">Total portfolio</th>
              <td />
              {/* Σ OF THE COLUMN, NOT THE DISTINCT PROJECT COUNT. A
                  split-funded project is a row under BOTH of its sources, so
                  the two figures differ the moment one exists — and a footer
                  that printed the distinct count would be the one cell in this
                  table that does not foot. The caption names the difference. */}
              <td>{model.fundingRowCount}</td>
              <td>{formatMoney(fundingTotal)}</td>
              {/* SUMMED, NOT WRITTEN. `footingShares` apportions by largest
                  remainder so this is 100.0 by construction; printing the
                  literal would make the claim unfalsifiable. */}
              <td>
                {fundingTotal > 0
                  ? `${funding.reduce((s, f) => s + f.share, 0).toFixed(1)}%`
                  : '—'}
              </td>
            </tr>
          </tfoot>
        </table>
        <p className="ct-cap">{model.fundCap}</p>
      </div>
    </section>
  );
}

export default FundingLedger;
