// The Work Order table, and the one place on this screen anything can be
// changed.
//
// FIVE COLUMNS: WO · Owner · Projects · Value · Override. The previous table had
// seven (estimate, override, effective, cost, a cost sparkline) and an
// Unassigned row, because it was the page's cross-check against the cost ledger.
// That ledger is gone, so the cross-check went with it: the cost lives in the
// banner and the funding band, and the exposure that used to be the Unassigned
// row is the rail beside this table.
//
// VALUE IS THE ESTIMATE, AND AN OVERRIDE REPLACES IT, WHICH IS WHY IT GOES
// MUTED. A Work Order's value is `estimate − credit` (derive/contractOfficial.ts);
// the Override column is the typed figure that counts INSTEAD when it is set.
// Both would be in the row at once, and the only honest way to show which one the
// portfolio uses is to quiet the one that does not: the Value cell drops to the
// faint ink and the input beside it takes the caution ink and border. Two
// channels, no chip, and no second "Effective" column carrying a figure that is
// one of the other two.
//
// IT FOOTS DOWN EVERY COLUMN AND ACROSS TO THE BANNER, and it foots ALL Work
// Orders, archived or not. Σ value and Σ override are the two columns' totals;
// the second footer row is what the banner calls Contracted (override where one
// is set). A closed Work Order is still contracted money, so hiding its row must
// not hide its figure: the collapsed Archive row carries its own subtotal, and
// the open rows plus that row come to the footer.
//
// CLOSED = ITS END DATE HAS PASSED (derive/workOrderTerm.ts). No end date means
// open, which is the honest default for a Work Order nobody has dated and is why
// the archive is empty on a store that has never been given a term.
//
// AN EM DASH, NOT A BLANK, FOR "NOT STATED". An owner nobody has named is an
// absence, the same distinction the rest of this page makes between a defended
// zero and a missing price.
//
// NOT A DataGrid. DataGrid is the editable-matrix primitive — sticky columns, FY
// bands, a footer row API — and this is five columns and a disclosure.

import { useState } from 'react';
import { ChevronIcon, MoneyInput, SectionHead } from '@/components/ui';
import { formatMoney } from '@/lib/format';
import { useStore } from '@/state/store';
import type { ContractModel, SowLine } from './contractModel';

export interface WorkOrderLedgerProps {
  model: ContractModel;
}

const ARCHIVE_ID = 'ct-wo-archive';

/** The figure a Work Order's row is worth before any override. */
const valueOf = (s: SowLine): number => s.estimate - s.credit;

function WoRow({ s }: { s: SowLine }) {
  const updateSow = useStore((st) => st.updateSow);
  const overridden = s.override !== null;
  const projectsTitle = s.projectNames.length > 0 ? s.projectNames.join(', ') : undefined;

  return (
    <tr>
      <th scope="row">
        <span className="ct-wo__code">
          {s.code}
          {s.label && <span className="ct-wo__label">{s.label}</span>}
        </span>
        <span className={'ct-wo__sub' + (s.term ? '' : ' ct-nil')}>{s.term ?? 'No term set'}</span>
      </th>
      <td className="ct-wo__own">{s.owner ?? <span className="ct-nil">—</span>}</td>
      <td title={projectsTitle}>
        {s.projectCount}
        {projectsTitle && <span className="sr-live">{`: ${projectsTitle}`}</span>}
      </td>
      <td className={overridden ? 'ct-wo__val is-muted' : 'ct-wo__val'}>
        {formatMoney(valueOf(s))}
        {s.credit > 0 && <span className="ct-wo__note">net of {formatMoney(s.credit)} credit</span>}
      </td>
      <td className="ct-wo__ovr">
        <MoneyInput
          value={s.override}
          onCommit={(next) => updateSow(s.code, { overrideValue: next })}
          clearable
          placeholder={formatMoney(valueOf(s))}
          ariaLabel={`Override contract value for ${s.code}`}
          className={'ct-wo__input' + (overridden ? ' is-set' : '')}
        />
      </td>
    </tr>
  );
}

export function WorkOrderLedger({ model }: WorkOrderLedgerProps) {
  const [archiveOpen, setArchiveOpen] = useState(false);

  const open = model.sows.filter((s) => !s.closed);
  const closed = model.sows.filter((s) => s.closed);
  const closedValue = closed.reduce((sum, s) => sum + valueOf(s), 0);
  const closedOverrides = closed.filter((s) => s.override !== null);
  const closedOverrideTotal = closedOverrides.reduce((sum, s) => sum + (s.override ?? 0), 0);

  return (
    <section className="ct-sect" aria-labelledby="ct-wo-h">
      <SectionHead
        id="ct-wo-h"
        title="Work orders"
        note={
          <>
            <span className="ct-sect__c num">
              {model.woCount} {model.woCount === 1 ? 'order' : 'orders'} ·{' '}
              {formatMoney(model.sowEffectiveTotal)} contracted
            </span>
            {model.woClaim}
          </>
        }
      />

      <div className="card ct-card">
        <table className="num ct-led ct-wo">
          <caption className="ct-led__cap">
            <span className="ct-led__capin">
              Value is the client estimate behind the order. Where an override is set it counts
              instead, and Value goes quiet.
            </span>
          </caption>
          <thead>
            <tr>
              <th scope="col">Work order</th>
              <th scope="col">Owner</th>
              <th scope="col">Projects</th>
              <th scope="col">Value</th>
              <th scope="col">Override</th>
            </tr>
          </thead>
          <tbody>
            {open.map((s) => (
              <WoRow key={s.code} s={s} />
            ))}
          </tbody>

          {closed.length > 0 && (
            <>
              <tbody className="ct-wo__arch">
                <tr>
                  <th scope="row" colSpan={3}>
                    <button
                      type="button"
                      className="ct-wo__toggle focus-ring"
                      aria-expanded={archiveOpen}
                      aria-controls={ARCHIVE_ID}
                      onClick={() => setArchiveOpen((v) => !v)}
                    >
                      <ChevronIcon dir={archiveOpen ? 'down' : 'right'} />
                      Archive · {closed.length} closed
                    </button>
                  </th>
                  <td className="ct-wo__val">{formatMoney(closedValue)}</td>
                  <td className={closedOverrides.length === 0 ? 'ct-nil' : 'ct-warn'}>
                    {closedOverrides.length === 0 ? '—' : formatMoney(closedOverrideTotal)}
                  </td>
                </tr>
              </tbody>
              <tbody id={ARCHIVE_ID} hidden={!archiveOpen}>
                {closed.map((s) => (
                  <WoRow key={s.code} s={s} />
                ))}
              </tbody>
            </>
          )}

          <tfoot>
            <tr>
              <th scope="row">All work orders</th>
              <td />
              <td>{model.woProjectCount}</td>
              <td>{formatMoney(model.sowEstimateTotal - model.sowCreditTotal)}</td>
              <td className={model.overrideCount === 0 ? 'ct-nil' : 'ct-warn'}>
                {model.overrideCount === 0 ? '—' : formatMoney(model.sowOverrideTotal)}
              </td>
            </tr>
            <tr className="ct-wo__eff">
              <th scope="row" colSpan={3}>
                Contracted, override where one is set
              </th>
              <td className={model.overrideCount === 0 ? undefined : 'ct-warn'}>
                {formatMoney(model.sowEffectiveTotal)}
              </td>
              <td />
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
