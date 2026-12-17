'use client';

// The delivery-group ledger: one <tbody> per group, worst forecast first (the
// model's order), each a selectable row over its plans' schedules.
//
// WHAT A ROW SAYS: what was sold (Quoted), what DevOps has sized (Backlog), how
// much of that is done and moving (Burned, In flight), how much of the stories
// carry an Effort (Coverage: the figure's own reliability), the room left in the
// quote (Headroom) and when the rest lands (Forecast). A plan row beneath says
// only what a plan knows: leaf tasks done of total, and its end date. Effort is
// never split across plans: DevOps attributes it to a project name, not a plan.
//
// FOLDED AND SEPARATED, so the table is only what there is to read:
//   quiet groups   (a quotation with no plan and no DevOps work) are ONE line;
//   not linked     (plans no quotation points at) are plan rows with no effort
//                  columns, in their own section at the end.
//
// SELECTION IS A BUTTON in the row's header cell (aria-pressed), so it is a tab
// stop and answers Enter and Space with no handler of ours. The selected group
// carries the words "In chart" and a heavier keyline, not a tint alone.
//
// NO EXTRACT: every effort column reads "—" and one note says what fills them.

import { Fragment } from 'react';
import { formatDate, formatMD, formatSignedMD } from '@/lib/format';
import {
  coverageLabel,
  hasEffort,
  isProvisional,
  leafProgress,
  ledgerSections,
  planEndOf,
  portfolioFigures,
  quietLine,
  slipLabel,
  slipTone,
} from './burnModel';
import type { PlanGroupRow, PlansModel } from './plansModel';

const COLS = 8;
const DASH = '—';

export interface BurnLedgerProps {
  model: PlansModel;
  /** The group the chart shows. */
  chartGroupId: string | null;
  onSelectGroup: (groupId: string) => void;
}

function PlanRows({ plans }: { plans: PlanGroupRow['plans'] }) {
  return (
    <>
      {plans.map((p) => {
        const prog = leafProgress(p);
        const end = planEndOf(p);
        return (
          <tr key={p.id} className="pb-plan">
            <th scope="row" className="pb-plan__name">
              {p.name}
            </th>
            <td colSpan={5} className="pb-plan__prog">
              {prog.total === 0 ? (
                <span className="pb-faint">no tasks</span>
              ) : (
                <>
                  <span className="pb-prog" aria-hidden="true">
                    <span className="pb-prog__fill" style={{ inlineSize: `${prog.pct}%` }} />
                  </span>
                  <span>
                    {prog.done} of {prog.total} tasks
                  </span>
                  <span className="pb-faint"> · {prog.pct}%</span>
                </>
              )}
            </td>
            <td colSpan={2} className="pb-plan__end">
              {end === null ? DASH : `ends ${formatDate(end)}`}
            </td>
          </tr>
        );
      })}
    </>
  );
}

function ForecastCell({ row, effort }: { row: PlanGroupRow; effort: boolean }) {
  if (!effort) return <td>{DASH}</td>;
  const { finish, slipWeeks } = row.totals.forecast;
  if (finish === null) return <td>{DASH}</td>;
  if (slipWeeks === null) {
    return (
      <td>
        <span className="pb-wk">{formatDate(finish)}</span>
        <span className="pb-sub">no plan end</span>
      </td>
    );
  }
  return (
    <td>
      <span className={`pb-wk pb-wk--${slipTone(slipWeeks)}`}>{slipLabel(slipWeeks)}</span>
      <span className="pb-sub">{formatDate(finish)}</span>
    </td>
  );
}

function GroupBody({
  model,
  row,
  selected,
  onSelect,
}: {
  model: PlansModel;
  row: PlanGroupRow;
  selected: boolean;
  onSelect: () => void;
}) {
  const e = row.totals.effort;
  const effort = hasEffort(model, row);
  const headroom = row.totals.headroomMD;
  const prov = effort && isProvisional(e.stories, e.sized);
  const quotes = row.projects.map((p) => p.name).join(', ');
  return (
    <tbody className={`pb-group${selected ? ' is-selected' : ''}`} data-group={row.group.id}>
      <tr className="pb-group__row">
        <th scope="row" className="pb-group__name">
          <button type="button" className="pb-pick" aria-pressed={selected} onClick={onSelect}>
            <span className="pb-pick__n">{row.label}</span>
            {row.atRisk && <span className="chip chip--negative pb-tag">At risk</span>}
            {selected && <span className="chip chip--quiet pb-tag">In chart</span>}
          </button>
          <span className="pb-sub pb-sub--left">
            {row.projects.length} {row.projects.length === 1 ? 'quotation' : 'quotations'}
            {quotes ? ` · ${quotes}` : ''}
          </span>
        </th>
        <td>{row.totals.quotedMD === null ? DASH : formatMD(row.totals.quotedMD)}</td>
        <td>{effort ? formatMD(e.backlogMD) : DASH}</td>
        <td>{effort ? formatMD(e.burnedMD) : DASH}</td>
        <td>{effort ? formatMD(e.inFlightMD) : DASH}</td>
        <td className="pb-cov">
          {model.devopsImport !== null && e.stories > 0 ? (
            <span className={prov ? 'pb-cov__note is-warn' : 'pb-cov__note'}>
              {coverageLabel(e.stories, e.sized)}
            </span>
          ) : (
            DASH
          )}
        </td>
        <td>
          {effort && headroom !== null ? (
            <>
              <span className={`pb-fig ${headroom < 0 ? 'pb-neg' : 'pb-pos'}`}>
                {formatSignedMD(headroom)}
              </span>
              {prov && <span className="pb-sub">provisional</span>}
            </>
          ) : (
            DASH
          )}
        </td>
        <ForecastCell row={row} effort={effort} />
      </tr>
      <PlanRows plans={row.plans} />
    </tbody>
  );
}

export function BurnLedger({ model, chartGroupId, onSelectGroup }: BurnLedgerProps) {
  const { rows, quiet, notLinked } = ledgerSections(model);
  const noExtract = model.devopsImport === null;
  const totals = !noExtract && rows.length > 0 ? portfolioFigures(model) : null;
  const q = quietLine(quiet);

  return (
    <div className="pb-scroll">
      <table className="pb-ledger num">
        <caption className="pb-sr">
          Delivery groups, worst forecast first. Select a group to chart it.
        </caption>
        <thead>
          <tr>
            <th scope="col">Group and quotations</th>
            <th scope="col">Quoted</th>
            <th scope="col">Backlog</th>
            <th scope="col">Burned</th>
            <th scope="col">In flight</th>
            <th scope="col" className="pb-l">
              Coverage
            </th>
            <th scope="col">Headroom</th>
            <th scope="col">Forecast</th>
          </tr>
        </thead>

        {rows.map((row) => (
          <GroupBody
            key={row.group.id}
            model={model}
            row={row}
            selected={row.group.id === chartGroupId}
            onSelect={() => onSelectGroup(row.group.id)}
          />
        ))}

        {quiet.length > 0 && (
          <tbody className="pb-quiet">
            <tr>
              <td colSpan={COLS}>
                {q.count} {q.count === 1 ? 'quotation' : 'quotations'} with no plan and no DevOps
                work: {q.names}
              </td>
            </tr>
          </tbody>
        )}

        {noExtract && rows.length > 0 && (
          <tbody className="pb-quiet">
            <tr>
              <td colSpan={COLS}>
                Backlog, burned and forecast fill in once a DevOps extract is imported.
              </td>
            </tr>
          </tbody>
        )}

        {notLinked.length > 0 && (
          <tbody className="pb-unlinked">
            <tr>
              <th colSpan={COLS} className="pb-unlinked__h">
                Not linked
                <span className="pb-sub pb-sub--inline">
                  Plans no quotation points at: schedule only, no effort to read.
                </span>
              </th>
            </tr>
            {notLinked.map((r) => (
              <Fragment key={r.group.id}>
                <PlanRows plans={r.plans} />
              </Fragment>
            ))}
          </tbody>
        )}

        {totals && (
          <tfoot>
            <tr>
              <th scope="row">All groups</th>
              <td>{formatMD(totals.quotedMD)}</td>
              <td>{formatMD(totals.backlogMD)}</td>
              <td>{formatMD(totals.burnedMD)}</td>
              <td>{formatMD(totals.inFlightMD)}</td>
              <td className="pb-cov">{coverageLabel(totals.stories, totals.sized)}</td>
              <td>
                <span className={`pb-fig ${totals.headroomMD < 0 ? 'pb-neg' : 'pb-pos'}`}>
                  {formatSignedMD(totals.headroomMD)}
                </span>
              </td>
              <td>
                {totals.atRisk} of {totals.groups} at risk
              </td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
