'use client';

// The burn ledger: one <tbody> per project name, least headroom first (the
// model's order), each a selectable row.
//
// WHAT A ROW SAYS: what was sold (Quoted), what DevOps has sized (Backlog), how
// much of that is done and moving (Burned, In flight), how many of the stories
// carry an Effort (Sized, "25 of 88": the figure's own reliability) and the room
// left in the quote (Headroom). A name whose backlog is past its quote carries
// the chip "Over quote". The line under the name is the COUNT of quotations
// behind it: they all carry the same name, so listing them said nothing.
//
// FOLDED, so the table is only what there is to read:
//   quiet rows     (a quotation with no DevOps work) are ONE line.
// WITH PLANNING ON (plansFeatures.ts) a row also carries its plans' schedule
// rows and the plans nobody linked get their own "Not linked" section. With it
// off neither exists.
//
// ARCHIVE. An editor gets a quiet "Archive" button on each row (accessible name
// "Archive <label>"): the row leaves the ledger, the chart and every total. The
// archived rows are listed below the table as "Archived (n)", each with
// "Restore" for an editor; a viewer sees the list without buttons. The buttons
// call `onArchive(row.names)` / `onRestore(row.names)`: the page decides what
// that does to the store.
//
// SELECTION IS A BUTTON in the row's header cell (aria-pressed), so it is a tab
// stop and answers Enter and Space with no handler of ours. The selected row
// carries the words "In chart" and a heavier keyline, not a tint alone.
//
// NO EXTRACT: every effort column reads "—" and one note says what fills them.
//
// ESTIMATES (n). A row with two or more quotations (and an extract) carries a
// disclosure button in place of the quotation count: aria-expanded, and
// aria-controls naming the sub-rows it reveals. Expanded, one `pb-est` sub-row
// per quotation in estimate date order: its period (months and quarters), its
// size in MD in the Quoted column (or "no Estimate" / "descoped"), and across
// the effort columns the MD used of it, what remains or how far it is over, and
// a status chip. The row's Burned fills the earliest estimate first (burn.ts
// `burnByEstimate`; burnModel.ts `estimateLines` words it), so the used MD
// adds up to Burned; a row with no quoted estimate gets one "unallocated" line
// carrying it instead. Local state: the disclosure is a reading aid, never in
// the URL or the store. One quotation gets none (it would repeat the row).
// Viewers see it too: it edits nothing.

import { Fragment, useId, useState } from 'react';
import { formatDate, formatMD, formatSignedMD } from '@/lib/format';
import {
  coverageLabel,
  estimateLines,
  hasEffort,
  hasEstimates,
  isProvisional,
  leafProgress,
  ledgerSections,
  planEndOf,
  portfolioFigures,
  quietLine,
  type EstimateStatus,
} from './burnModel';
import type { PlanGroupRow, PlansModel } from './plansModel';

const DASH = '—';

export interface BurnLedgerProps {
  model: PlansModel;
  /** The row the chart shows. */
  chartGroupId: string | null;
  onSelectGroup: (groupId: string) => void;
  /** The session may archive and restore. Viewers see the archived list only. */
  canEdit: boolean;
  onArchive: (names: string[]) => void;
  onRestore: (names: string[]) => void;
}

function PlanRows({ plans, actionCols }: { plans: PlanGroupRow['plans']; actionCols: number }) {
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
            <td colSpan={1 + actionCols} className="pb-plan__end">
              {end === null ? DASH : `ends ${formatDate(end)}`}
            </td>
          </tr>
        );
      })}
    </>
  );
}

const STATUS_CHIP: Record<EstimateStatus, string> = {
  over: 'chip chip--negative',
  'used up': 'chip',
  'in use': 'chip chip--quiet',
  'not started': 'chip chip--quiet',
  'no Estimate': 'chip chip--quiet',
  descoped: 'chip chip--descoped',
};

function EstimateRows({
  row,
  idOf,
  actionCols,
}: {
  row: PlanGroupRow;
  idOf: (i: number) => string;
  actionCols: number;
}) {
  const { lines, unallocatedMD } = estimateLines(row);
  return (
    <>
      {lines.map((l, i) => (
        <tr key={l.projectId} id={idOf(i)} className="pb-est">
          <th scope="row" className="pb-est__name">
            {l.period}
          </th>
          <td>{l.size}</td>
          <td colSpan={5} className="pb-est__burn">
            <span>{l.used}</span>
            {l.left !== null && <span className="pb-faint"> · {l.left}</span>}
            <span className={`${STATUS_CHIP[l.status]} pb-tag`}>{l.status}</span>
          </td>
          {actionCols > 0 && <td />}
        </tr>
      ))}
      {unallocatedMD > 0 && (
        <tr id={idOf(lines.length)} className="pb-est pb-est--rest">
          <th scope="row" className="pb-est__name">
            Unallocated: no Estimate to draw from
          </th>
          <td>{DASH}</td>
          <td colSpan={5} className="pb-est__burn">
            burned {formatMD(unallocatedMD)}
          </td>
          {actionCols > 0 && <td />}
        </tr>
      )}
    </>
  );
}

/** How many sub-rows EstimateRows draws, for aria-controls. */
function estimateRowCount(row: PlanGroupRow): number {
  return row.estimates.estimates.length + (row.estimates.unallocatedMD > 0 ? 1 : 0);
}

function GroupBody({
  model,
  row,
  selected,
  canEdit,
  onSelect,
  onArchive,
}: {
  model: PlansModel;
  row: PlanGroupRow;
  selected: boolean;
  canEdit: boolean;
  onSelect: () => void;
  onArchive: () => void;
}) {
  const e = row.totals.effort;
  const effort = hasEffort(model, row);
  const headroom = row.totals.headroomMD;
  const prov = effort && isProvisional(e.stories, e.sized);
  const expandable = hasEstimates(model, row);
  const [open, setOpen] = useState(false);
  const baseId = useId();
  const idOf = (i: number) => `${baseId}-est-${i}`;
  const controls = Array.from({ length: estimateRowCount(row) }, (_, i) => idOf(i)).join(' ');
  return (
    <tbody className={`pb-group${selected ? ' is-selected' : ''}`} data-group={row.group.id}>
      <tr className="pb-group__row">
        <th scope="row" className="pb-group__name">
          <button type="button" className="pb-pick" aria-pressed={selected} onClick={onSelect}>
            <span className="pb-pick__n">{row.label}</span>
            {row.overQuote && <span className="chip chip--negative pb-tag">Over quote</span>}
            {selected && <span className="chip chip--quiet pb-tag">In chart</span>}
          </button>
          {expandable ? (
            <span className="pb-sub pb-sub--left">
              <button
                type="button"
                className="pb-link pb-est-toggle"
                aria-expanded={open}
                aria-controls={controls}
                onClick={() => setOpen((o) => !o)}
              >
                Estimates ({row.projects.length})
                <span className="pb-est-toggle__mark" aria-hidden="true">
                  {open ? '▾' : '▸'}
                </span>
              </button>
            </span>
          ) : (
            <span className="pb-sub pb-sub--left">
              {row.projects.length} {row.projects.length === 1 ? 'quotation' : 'quotations'}
            </span>
          )}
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
        {canEdit && (
          <td className="pb-act">
            <button
              type="button"
              className="pb-link"
              aria-label={`Archive ${row.label}`}
              onClick={onArchive}
            >
              Archive
            </button>
          </td>
        )}
      </tr>
      {expandable && open && <EstimateRows row={row} idOf={idOf} actionCols={canEdit ? 1 : 0} />}
      <PlanRows plans={row.plans} actionCols={canEdit ? 1 : 0} />
    </tbody>
  );
}

function Archived({
  rows,
  orphans,
  canEdit,
  onRestore,
}: {
  rows: PlanGroupRow[];
  /** Archive entries no project carries any more: restorable, never charted. */
  orphans: string[];
  canEdit: boolean;
  onRestore: (names: string[]) => void;
}) {
  return (
    <section className="pb-archived" aria-labelledby="pb-archived-h">
      <h3 className="pb-archived__h" id="pb-archived-h">
        Archived ({rows.length + orphans.length})
      </h3>
      <p className="pb-archived__note">Left out of the chart and every total.</p>
      <ul className="pb-archived__list">
        {rows.map((r) => (
          <li className="pb-archived__item" key={r.group.id}>
            <span className="pb-archived__name">{r.label}</span>
            {canEdit && (
              <button
                type="button"
                className="pb-link"
                aria-label={`Restore ${r.label}`}
                onClick={() => onRestore(r.names)}
              >
                Restore
              </button>
            )}
          </li>
        ))}
        {orphans.map((name) => (
          <li className="pb-archived__item" key={`orphan:${name}`}>
            <span className="pb-archived__name">
              {name} <span className="pb-faint">· no project carries this name now</span>
            </span>
            {canEdit && (
              <button
                type="button"
                className="pb-link"
                aria-label={`Restore ${name}`}
                onClick={() => onRestore([name])}
              >
                Restore
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function BurnLedger({
  model,
  chartGroupId,
  onSelectGroup,
  canEdit,
  onArchive,
  onRestore,
}: BurnLedgerProps) {
  const { rows, quiet, notLinked } = ledgerSections(model);
  const noExtract = model.devopsImport === null;
  const totals = !noExtract && rows.length > 0 ? portfolioFigures(model) : null;
  const q = quietLine(quiet);
  const cols = canEdit ? 8 : 7;
  const nothing = rows.length === 0 && quiet.length === 0 && notLinked.length === 0;

  return (
    <>
      {nothing && model.archived.length > 0 ? (
        <p className="pb-quiet-note">Every project is archived. Restore one to chart it again.</p>
      ) : (
        <div className="pb-scroll">
          <table className="pb-ledger num">
            <caption className="pb-sr">
              Projects, least headroom first. Select a project to chart it.
            </caption>
            <thead>
              <tr>
                <th scope="col">Project and quotations</th>
                <th scope="col">Quoted</th>
                <th scope="col">Backlog</th>
                <th scope="col">Burned</th>
                <th scope="col">In flight</th>
                <th scope="col" className="pb-l">
                  Sized
                </th>
                <th scope="col">Headroom</th>
                {canEdit && (
                  <th scope="col" className="pb-act">
                    <span className="pb-sr">Actions</span>
                  </th>
                )}
              </tr>
            </thead>

            {rows.map((row) => (
              <GroupBody
                key={row.group.id}
                model={model}
                row={row}
                selected={row.group.id === chartGroupId}
                canEdit={canEdit}
                onSelect={() => onSelectGroup(row.group.id)}
                onArchive={() => onArchive(row.names)}
              />
            ))}

            {quiet.length > 0 && (
              <tbody className="pb-quiet">
                <tr>
                  <td colSpan={cols}>
                    {q.count} {q.count === 1 ? 'quotation' : 'quotations'} with no DevOps work:{' '}
                    {q.names}
                  </td>
                </tr>
              </tbody>
            )}

            {noExtract && rows.length > 0 && (
              <tbody className="pb-quiet">
                <tr>
                  <td colSpan={cols}>
                    Backlog and burned fill in once a DevOps extract is imported.
                  </td>
                </tr>
              </tbody>
            )}

            {notLinked.length > 0 && (
              <tbody className="pb-unlinked">
                <tr>
                  <th colSpan={cols} className="pb-unlinked__h">
                    Not linked
                    <span className="pb-sub pb-sub--inline">
                      Plans no quotation points at: schedule only, no effort to read.
                    </span>
                  </th>
                </tr>
                {notLinked.map((r) => (
                  <Fragment key={r.group.id}>
                    <PlanRows plans={r.plans} actionCols={canEdit ? 1 : 0} />
                  </Fragment>
                ))}
              </tbody>
            )}

            {totals && (
              <tfoot>
                <tr>
                  <th scope="row">
                    All projects
                    <span className="pb-sub pb-sub--left">
                      {totals.overQuote} of {totals.groups} over quote
                    </span>
                  </th>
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
                  {canEdit && <td />}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {model.archived.length + model.archivedOrphans.length > 0 && (
        <Archived
          rows={model.archived}
          orphans={model.archivedOrphans}
          canEdit={canEdit}
          onRestore={onRestore}
        />
      )}
    </>
  );
}
