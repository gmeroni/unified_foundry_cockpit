// The funding band: its own full-width band directly under the banner, and the
// one place in the product where a funding source is a COLOUR.
//
// It earns the four categorical hues because here funding is ALONE and
// LEGENDED — there is no state hue anywhere in this band, so a reader never has
// to decide whether a colour means "EOS Growth" or "short". Everywhere else in
// the app a funding source is the two-letter code in a `.chip`, and the code is
// on every tile here, beside the swatch, so the mapping is taught here and read
// everywhere.
//
// ONE SEGMENTED BAR AND FOUR TILES, IN THE SAME ORDER. The bar is the
// proportion and the tiles are the figures; a segment is matched to its tile by
// position and by hue, and the tile also carries the swatch and the code, so no
// reading depends on telling four hues apart. The bar is `aria-hidden` for that
// reason: the tiles are the same facts in words. A segment is never labelled
// with text, because the four fund hues were tuned to clear 3:1 as a graphic
// (tokens.css) and not 4.5:1 as an ink.
//
// COST BASIS, AND THE HEAD SAYS SO. A funding source pays for WORK, so this
// splits the internal FTE × rate cost — the same figure the banner's thinner bar
// measures. It has always been the cost basis; it was the second table on a
// page that never said so, which is half of why the old screen read as two
// unrelated pages.
//
// THE BAND REPLACES THE FUNDING TABLE AND LOSES NOTHING IT HAD: source, code,
// project count, amount and share are all on a tile. What it drops is the share
// bar per row (the one bar above does that job) and the footer, whose total is
// in the head and whose identity is in the caption.

import { SectionHead } from '@/components/ui';
import { formatMoney } from '@/lib/format';
import type { ContractModel } from './contractModel';

export interface FundingLedgerProps {
  model: ContractModel;
}

export function FundingLedger({ model }: FundingLedgerProps) {
  const { funding, fundingTotal } = model;
  const carriers = funding.filter((f) => f.amount > 0);

  return (
    <section className="band band--soft page-inset ct-fund" aria-labelledby="ct-fund-h">
      <SectionHead
        id="ct-fund-h"
        title="Funding"
        note={
          <>
            <span className="ct-sect__c num">
              {carriers.length} {carriers.length === 1 ? 'source' : 'sources'} ·{' '}
              {formatMoney(fundingTotal)} internal cost
            </span>
            {model.fundClaim}
          </>
        }
      />

      <div className="ct-fund__bar" aria-hidden="true">
        {carriers.map((f) => (
          <i key={f.source} className={`fund--${f.mod}`} style={{ flexGrow: f.share }} />
        ))}
      </div>

      {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- list-style:none drops list semantics in Safari */}
      <ul className="ct-fund__tiles" role="list" aria-label="Funding by source">
        {funding.map((f) => (
          <li key={f.source} className={`ct-ft fund--${f.mod}`}>
            <span className="ct-ft__top">
              <i className="ct-ft__sw" aria-hidden="true" />
              <span className="ct-ft__name">{f.source}</span>
              <span className={`chip chip--${f.mod}`}>{f.code}</span>
            </span>
            <span className="ct-ft__v num">{formatMoney(f.amount)}</span>
            <span className="ct-ft__m num">
              {f.share.toFixed(1)}% · {f.projectCount}{' '}
              {f.projectCount === 1 ? 'project' : 'projects'}
            </span>
          </li>
        ))}
      </ul>

      <p className="ct-fund__cap">{model.fundCap}</p>
    </section>
  );
}

export default FundingLedger;
