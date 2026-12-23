// The banner's two bars, as data.
//
// A FUNCTION AND NOT A COMPONENT, because `PageHero` already is the component
// and `HeroBars.tsx` is the markup. What lives here is the decision this screen
// owns: what the two bars are measured against.
//
// THE BANNER MAKES ONE CLAIM WITH ONE NUMBER. The portfolio is the dominant
// figure; the bar under it says how much of it is signed (solid) and how much is
// priced and unsigned (the hatch), and the sum of the two is the number above.
// The old banner carried four equal figures with a meter each, which asked a
// reader to hold a 2x2 and find the one that mattered. It never did.
//
// THE COST BAR IS ON THE SAME SCALE, AND THE SCALE IS THE LARGER OF THE TWO. Two
// bars that each fill their own track are two proportions, and the page is
// about the gap between two bases: "internal cost is 85% of the portfolio" is a
// claim about LENGTH, so the lengths have to be comparable. When cost exceeds
// the portfolio the cost bar takes the whole track and the portfolio bar is the
// shorter one -- the page says the work costs more than it sells for by
// showing it, instead of clamping the cost bar at 100% and hiding it.
//
// NO MARGIN FIGURE. Portfolio is the client estimate and cost is FTE x rate; a
// "margin" between them is a subtraction across two bases that this product
// refuses everywhere else (DESIGN.md, "two bases"). The percentage is cost
// OF portfolio, which is a ratio between two measurements and says so.
//
// NO HATCH FIGURE COLOUR HERE. The hatch is the category and the red ink on the
// pipeline AMOUNT is the judgement, exactly as everywhere else on this page.

import type { ContractModel } from './contractModel';

/** A part of a whole, 0..100, clamped, and 0 when the whole is zero. */
export const sharePct = (part: number, whole: number): number =>
  whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0;

export interface HeroBars {
  /** The shared scale in euro: the larger of portfolio and cost. 0 = nothing to draw. */
  scale: number;
  /** Widths as 0..100 of the SCALE, not of each bar's own total. */
  contractedPct: number;
  pipelinePct: number;
  costPct: number;
  /** Cost as a whole percent of portfolio. Null when there is no portfolio to compare. */
  costOfPortfolio: number | null;
  /** Contracted and pipeline as whole percents of the portfolio. Null when it is zero. */
  contractedShare: number | null;
  pipelineShare: number | null;
}

export function heroBars(model: ContractModel): HeroBars {
  const scale = Math.max(model.portfolio, model.costTotal, 0);
  const hasPortfolio = model.portfolio > 0;
  return {
    scale,
    // A negative segment has no length. Net pipeline goes negative when more
    // scope was descoped than is in the pipeline, and a bar cannot be drawn
    // backwards; the legend still prints the signed figure.
    contractedPct: sharePct(model.contracted, scale),
    pipelinePct: sharePct(model.netPipeline, scale),
    costPct: sharePct(model.costTotal, scale),
    costOfPortfolio: hasPortfolio ? Math.round((model.costTotal / model.portfolio) * 100) : null,
    contractedShare: hasPortfolio ? Math.round(sharePct(model.contracted, model.portfolio)) : null,
    pipelineShare: hasPortfolio ? Math.round(sharePct(model.netPipeline, model.portfolio)) : null,
  };
}
