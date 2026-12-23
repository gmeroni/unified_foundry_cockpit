// The soft band: the quarter in both of its bases, footing.
//
// WHAT THIS REPLACES, AND WHY IT IS NOT THE SAME BAND RESKINNED. The old
// `.quarter-estimate` strip printed three figures in a row — Estimate, Actual,
// Variance — with nothing saying what either of the first two measured. On the
// committed seed that read "€0 · €618,480 · -€618,480", which a reader can only
// take as a catastrophic overrun. It is not one. It is a quarter nobody has
// quoted yet. The words "Actual" and "Variance" over two different measurement
// bases are what made a correct arithmetic into a false statement, and that is
// the same finding Contract landed one screen along.
//
// THE SPLIT IS INDENTED UNDER THE COST AND NOT BESIDE THE ESTIMATE. A Work
// Order is recorded per project-QUARTER; the client estimate is one manual
// total per project, prorated for display. So "x% of the estimate is on a Work
// Order" has no referent, and the mockup's share bar — which splits the
// estimate — cannot be drawn against real data. demandModel.ts has the full
// argument. The bar spans the three rows it describes and no others.
//
// EVERY CAPTION IS COMPUTED. `model.splitCap` quotes its own arithmetic, from
// demandModel.ts, beside the figures it claims about. A footing sentence
// written by hand over a live table is the most dangerous thing on a screen:
// it looks right in every screenshot ever taken of it.

import { Band } from '@/components/ui';
import { formatMoney, formatSignedMoney } from '@/lib/format';
import { plural } from '@/lib/words';
import type { DemandModel } from './demandModel';

export interface QuarterLedgerProps {
  model: DemandModel;
}

export function QuarterLedger({ model }: QuarterLedgerProps) {
  const covered = Math.round(model.coveredShare * 100);
  const hasCost = model.costTotal > 0;

  return (
    <Band
      headingId="dm-split-h"
      claim={model.splitClaim}
      note={model.splitNote}
      figures={
        <div className="card dm-card">
          <table className="num dm-led">
            <caption className="dm-led__cap">
              <span className="dm-led__capin">
                {model.quarterKey}
                <span className="dm-led__unit">
                  across {model.inView} {plural(model.inView, 'project')} in view
                </span>
              </span>
            </caption>
            <thead>
              <tr>
                <th scope="col">Basis</th>
                <th scope="col">{model.quarterKey}</th>
                <th scope="col" className="dm-led__sharecol">
                  Share of the internal cost
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Client estimate</th>
                <td>{formatMoney(model.estimate)}</td>
                {/* NOT AN EMPTY CELL. The absence of a split here is a FACT
                    about the data model, and it is the one a reader is most
                    likely to ask about on seeing a bar beside the row below. */}
                <td className="dm-led__nil">Not split by Work Order</td>
              </tr>
              <tr>
                <th scope="row">Internal cost</th>
                <td>{formatMoney(model.costTotal)}</td>
                {/* ONE CELL SPANNING THE THREE ROWS IT DESCRIBES. The bar
                    belongs to the cost and its two halves, not to the estimate
                    above it and not to the variance below. */}
                <td rowSpan={3} className="dm-led__share">
                  {hasCost ? (
                    <>
                      <span className="dm-bar dm-bar--lg" aria-hidden="true">
                        <i style={{ width: `${covered}%` }} />
                        <i className="dm-bar__pipe" style={{ width: `${100 - covered}%` }} />
                      </span>
                      <span className="dm-led__sharek">
                        <span>{covered}% on a Work Order</span>
                        <span className="dm-neg">{100 - covered}% on none</span>
                      </span>
                    </>
                  ) : (
                    <span className="dm-nil">Nothing to split</span>
                  )}
                </td>
              </tr>
              <tr className="dm-led__sub">
                <th scope="row">On a Work Order</th>
                <td>{formatMoney(model.onWorkOrder)}</td>
              </tr>
              <tr className="dm-led__sub">
                <th scope="row">On none</th>
                <td className={model.unsigned > 0 ? 'dm-neg' : undefined}>
                  {formatMoney(model.unsigned)}
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Variance</th>
                <td className={model.variance < 0 ? 'dm-neg' : undefined}>
                  {formatSignedMoney(model.variance)}
                </td>
                <td className="dm-led__nil">Estimate − cost</td>
              </tr>
            </tfoot>
          </table>
          <p className="dm-cap">{model.splitCap}</p>
        </div>
      }
    >
      {/* THE LEGEND DRAWS THIS SCREEN'S OWN MARK. The hatch above takes no
          colour at all — DESIGN.md's table gives pipeline/uncontracted no hue
          and carries the category on the texture — so the red on "On none" is
          a separate channel saying something separate. */}
      <div className="dm-leg">
        <span className="dm-leg__i">
          <i className="dm-leg__b" /> on a Work Order
        </span>
        <span className="dm-leg__i">
          <i className="dm-leg__b dm-leg__b--pipe" /> costed, on none
        </span>
        <span className="dm-leg__i dm-leg__note">
          The hatch is the category. The red ink is the judgement, and only the second one is a
          claim about whether it matters.
        </span>
      </div>
    </Band>
  );
}

export default QuarterLedger;
