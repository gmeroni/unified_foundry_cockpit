// The Work Order ledger, and the one place on this screen anything can be
// changed.
//
// IT FOOTS DOWN EVERY COLUMN AND ACROSS EVERY ROW, and the caption says which:
//
//   estimate − credit            = what the row would be worth
//   override ?? (estimate − credit) = effective, per row
//   Σ effective                  = the hero's Contracted
//   Σ cost (including Unassigned)= the hero's Internal cost
//
// THE UNASSIGNED ROW IS IN THE SAME TBODY AS THE WORK ORDERS, which is what
// makes the last of those identities worth anything: the row's cost IS the
// "on nothing" row of the cost ledger one band up, to the euro, so two tables
// of the same money cross-check instead of restating.
//
// AN EM DASH, NOT €0, ON THE UNASSIGNED ROW'S MONEY COLUMNS. A project on no
// Work Order has no Work Order estimate — that is an ABSENCE, not a zero, and
// the mockup's own page-local CSS separates the two for exactly this cell.
// Nothing else on this page swaps a figure the roll-up returned for a dash:
// every €0 below is a real sum of real (zero) estimates and stays a €0.
//
// NOT A DataGrid. DataGrid is the editable-matrix primitive — sticky columns,
// FY bands, a footer row API — and this is five columns and four rows. The
// previous version used one, inside a collapsed accordion, behind a segmented
// toggle; three layers of chrome over a table you can read in one fixation.

import { MoneyInput, SectionHead, Sparkline } from '@/components/ui';
import { formatMoney } from '@/lib/format';
import { useStore } from '@/state/store';
import type { ContractModel } from './contractModel';

export interface WorkOrderLedgerProps {
  model: ContractModel;
}

export function WorkOrderLedger({ model }: WorkOrderLedgerProps) {
  const updateSow = useStore((s) => s.updateSow);
  const unassignedCost = model.costPipeline;
  const unassignedCount = model.unassignedNames.length;

  // A TREND COLUMN IS A SHAPE, AND A ONE-QUARTER HORIZON HAS NO SHAPE. Every
  // row would be a single dot, three dots in a column that exists to let a
  // reader compare trajectories — a chart drawn because the component is
  // available rather than because there is a trajectory. It appears the
  // moment the horizon does. On the committed seed (`quarterKeys === ['Q3.26']`)
  // it is not rendered at all.
  const showTrend = model.quarterKeys.length > 1;
  const cols = 6 + (showTrend ? 1 : 0);

  return (
    <section className="ct-sect" aria-labelledby="ct-wo-h">
      <SectionHead
        id="ct-wo-h"
        title="Work orders"
        note={
          <>
            <span className="ct-sect__c num">
              {model.woCount} {model.woCount === 1 ? 'order' : 'orders'} ·{' '}
              {formatMoney(model.sowEffectiveTotal)} effective
            </span>
            {model.woClaim}
          </>
        }
      />

      <div className="card ct-card" data-cols={cols}>
        <table className="num ct-led ct-wo">
          <caption className="ct-led__cap">
            <span className="ct-led__capin">
              Effective is what we invoice against: the override where one is set, the estimate
              where none is.
            </span>
          </caption>
          <thead>
            <tr>
              <th scope="col">Work order</th>
              <th scope="col">Projects</th>
              <th scope="col">Estimate</th>
              <th scope="col">Override</th>
              <th scope="col">Effective</th>
              <th scope="col">Cost</th>
              {showTrend && <th scope="col">Cost by quarter</th>}
            </tr>
          </thead>
          <tbody>
            {model.sows.map((s) => (
              <tr key={s.code}>
                <th scope="row">
                  <span className="ct-wo__code">
                    {s.code}
                    {s.overridden && <span className="chip chip--quiet">override set</span>}
                  </span>
                  {s.projectNames.length > 0 && (
                    <span className="ct-wo__sub">{s.projectNames.join(' · ')}</span>
                  )}
                </th>
                <td>{s.projectCount}</td>
                <td>
                  {formatMoney(s.estimate)}
                  {s.credit > 0 && (
                    <span className="ct-wo__note">incl. −{formatMoney(s.credit)} credit</span>
                  )}
                </td>
                <td className="ct-wo__ovr">
                  <MoneyInput
                    value={s.override}
                    onCommit={(next) => updateSow(s.code, { overrideValue: next })}
                    clearable
                    placeholder={formatMoney(s.estimate - s.credit)}
                    ariaLabel={`Override contract value for ${s.code}`}
                    className={'ct-wo__input' + (s.overridden ? ' is-set' : '')}
                  />
                </td>
                <td className={s.overridden ? 'ct-warn' : undefined}>{formatMoney(s.effective)}</td>
                <td>{formatMoney(s.cost)}</td>
                {showTrend && (
                  <td className="ct-wo__trend">
                    {/* `tolerance={null}`: a money series has no band to be
                        inside or outside of, and the component's ±0.5 default
                        would draw a half-euro strip around zero. The y-domain
                        is the model's, shared across the rows, because only
                        the model can see the whole column. */}
                    <Sparkline
                      points={s.costSeries}
                      top={model.sparkTop}
                      bottom={model.sparkBottom}
                      tone="neutral"
                      tolerance={null}
                    />
                  </td>
                )}
              </tr>
            ))}

            {unassignedCount > 0 && (
              <tr className="ct-wo__unassigned">
                <th scope="row">
                  <span className="ct-wo__code">Unassigned</span>
                  <span className="ct-wo__sub">{model.unassignedNames.join(' · ')}</span>
                </th>
                <td>{unassignedCount}</td>
                {/* NOT €0 THREE TIMES. There is no Work Order here, so there is
                    no Work Order estimate, override or effective value to
                    print — an absence, which is a different fact from a
                    defended zero and takes a different mark. */}
                <td className="ct-nil">—</td>
                <td className="ct-nil">—</td>
                <td className="ct-nil">—</td>
                <td className="ct-neg">{formatMoney(unassignedCost)}</td>
                {showTrend && <td />}
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">All projects</th>
              <td>{model.projectCount}</td>
              <td>{formatMoney(model.sowEstimateTotal)}</td>
              <td className={model.overrideCount === 0 ? 'ct-nil' : 'ct-warn'}>
                {model.overrideCount === 0 ? '—' : formatMoney(model.sowOverrideTotal)}
              </td>
              <td>{formatMoney(model.sowEffectiveTotal)}</td>
              <td>{formatMoney(model.costTotal)}</td>
              {showTrend && <td />}
            </tr>
          </tfoot>
        </table>
        <p className="ct-cap">{model.woCap}</p>
      </div>

      {model.orphanWos.length > 0 && (
        <p className="ct-orphan">
          {model.orphanWos.map((o) => o.code).join(', ')} —{' '}
          {model.orphanWos.length === 1 ? 'a code' : 'codes'} a project references that the Work
          Order list does not hold, carrying{' '}
          <span className="num">
            {formatMoney(model.orphanWos.reduce((s, o) => s + o.amount, 0))}
          </span>{' '}
          of cost that no row above can show.
        </p>
      )}
    </section>
  );
}

export default WorkOrderLedger;
