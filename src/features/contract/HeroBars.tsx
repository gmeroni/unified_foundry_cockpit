// The banner's bars, inside the lead figure's inverse tile.
//
// ONE BAR SPLIT INTO TWO, AND A THINNER BAR UNDER IT. Both are drawn on one
// scale (see contractHero.ts), so the length of the second against the first IS
// the claim and no figure has to say it twice. The labels do not restate the
// bars; they carry the numbers a bar cannot, and they are the accessible
// content: both bars are `aria-hidden`, because the text beside them is the
// same fact in words and a screen reader should hear it once.
//
// THE HATCH IS RE-POINTED FOR THE TILE, NOT RE-DRAWN. `.ct-hb` (contract.css)
// re-points the gap and ink to the navy values and restates `--c-hatch` with
// the shared pitch variables, because a custom property resolves where it is
// declared and the `:root` one has the card ground baked in. Same mechanism as
// `.rail` (styles/recipes.css). Nothing here owns a second hatch.

import { formatMoney } from '@/lib/format';
import type { ContractModel } from './contractModel';
import { heroBars } from './contractHero';

export interface HeroBarsProps {
  model: ContractModel;
}

export function HeroBars({ model }: HeroBarsProps) {
  const bars = heroBars(model);
  const hasCost = model.costTotal > 0;

  return (
    <div className="ct-hb">
      <span className="ct-hb__bar ct-hb__bar--lg" aria-hidden="true">
        <i className="ct-hb__c" style={{ width: `${bars.contractedPct}%` }} />
        <i className="ct-hb__p" style={{ width: `${bars.pipelinePct}%` }} />
      </span>

      <div className="ct-hb__leg">
        <span className="ct-hb__k">
          <i className="ct-hb__sw ct-hb__sw--c" aria-hidden="true" />
          Contracted <span className="num ct-hb__n">{formatMoney(model.contracted)}</span>
          {bars.contractedShare !== null && (
            <span className="ct-hb__pct num">{bars.contractedShare}%</span>
          )}
        </span>
        <span className="ct-hb__k">
          <i className="ct-hb__sw ct-hb__sw--p" aria-hidden="true" />
          Pipeline{' '}
          <span className={'num ct-hb__n' + (model.netPipeline > 0 ? ' ct-hb__n--neg' : '')}>
            {formatMoney(model.netPipeline)}
          </span>
          {bars.pipelineShare !== null && (
            <span className="ct-hb__pct num">{bars.pipelineShare}%</span>
          )}
        </span>
      </div>

      <span className="ct-hb__bar ct-hb__bar--sm" aria-hidden="true">
        <i className="ct-hb__cost" style={{ width: `${bars.costPct}%` }} />
      </span>

      <p className="ct-hb__cost-l">
        {hasCost ? (
          <>
            Internal cost <span className="num ct-hb__n">{formatMoney(model.costTotal)}</span>
            {bars.costOfPortfolio !== null
              ? ` · ${bars.costOfPortfolio}% of portfolio`
              : ' · no client estimate to set it against'}
          </>
        ) : (
          'Internal cost · nothing costed yet'
        )}
      </p>
    </div>
  );
}

export default HeroBars;
