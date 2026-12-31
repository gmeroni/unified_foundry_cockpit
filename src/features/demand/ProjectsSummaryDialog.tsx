// ProjectsSummaryDialog — a table-like read-out of project amounts for a chosen
// LENS (uncontracted pipeline, or the value on one specific Work Order),
// accumulated through the selected quarter. A dropdown picks the lens; a switch
// collapses the per-project table into a by-funding-source summary. Each amount
// is split across the project's funding source(s); a footer reconciles the net
// total (this quarter vs carried from earlier). "Download image" renders the same
// data to a PNG (projectsSummaryImage.ts).

import { useMemo, useState } from 'react';
import type { Project, Sow } from '@/domain/types';

import { formatMoney, formatSignedMoney } from '@/lib/format';
import { useCost, useKnownWoCodes } from '@/state/hooks';
import { useSelectedQuarter } from '@/state/quarter';
import { Button, DownloadIcon, Modal, Select, Toggle } from '@/components/ui';
import { lensBreakdown, type AmountLens } from '@/derive/estimateSplit';
// Types only — the 336 lines of canvas drawing behind them are loaded on the
// export CLICK (see onClick below), not with the Demand view.
import type { SummaryProjectRow, SummarySourceRow } from './projectsSummaryImage';
import { FUND_MOD } from '@/domain/funding';
import { summaryCsvRows, summaryTotals } from './summaryCsv';
import { csvFilename, downloadCsv } from '@/lib/exportCsv';
import { fundingShares, projectEstimateSplit, reducesNetPipeline, woLabel } from '@/derive/project';

const lensToValue = (lens: AmountLens): string =>
  lens.kind === 'pipeline' ? 'pipeline' : `wo:${lens.code}`;
const valueToLens = (v: string): AmountLens =>
  v.startsWith('wo:') ? { kind: 'wo', code: v.slice(3) } : { kind: 'pipeline' };

export interface ProjectsSummaryDialogProps {
  open: boolean;
  onClose: () => void;
  /** All projects — the dialog picks the relevant set per lens + quarter. */
  projects: Project[];
  /** Work Orders, for the lens dropdown. */
  sows: Sow[];
  /** Lens to open on (defaults from the page filter). */
  initialLens: AmountLens;
}

export function ProjectsSummaryDialog({
  open,
  onClose,
  projects,
  sows,
  initialLens,
}: ProjectsSummaryDialogProps) {
  // C15: read the quarter here rather than take it as a prop. This was the only
  // place `selectedQuarter` was drilled — every other consumer already calls
  // the hook itself.
  const { selectedQuarter } = useSelectedQuarter();
  const cost = useCost();
  // Both start fresh on every open: the parent mounts this dialog only while
  // it is open, so initialLens is already the page filter at that moment.
  const [lens, setLens] = useState<AmountLens>(initialLens);
  const [bySource, setBySource] = useState(false);

  const knownWo = useKnownWoCodes();

  const lensOptions = useMemo(
    () => [
      { value: 'pipeline', label: 'Pipeline (not yet contracted)' },
      ...[...sows]
        .sort((a, b) => a.order - b.order)
        .map((s) => ({ value: `wo:${s.code}`, label: woLabel(s.code, s.label) })),
    ],
    [sows],
  );

  const rows = useMemo<SummaryProjectRow[]>(() => {
    const out: SummaryProjectRow[] = [];
    for (const p of projects) {
      // Descoped: excluded from a WO lens entirely, and from pipeline once its
      // estimate has been credited to a WO (it's no longer removed opportunity).
      if (lens.kind === 'wo' && p.descoped) continue;
      if (lens.kind === 'pipeline' && p.descoped && !reducesNetPipeline(p, knownWo)) continue;

      const { estimateByQuarter: estByQuarter } = projectEstimateSplit(p, cost);
      const bd = lensBreakdown(estByQuarter, p.woByQuarter, selectedQuarter, p.descoped, lens);
      if (Math.abs(bd.total) < 1) continue; // no amount for this lens

      const funding = fundingShares(p).map((f) => ({
        label: f.source,
        amount: bd.total * f.share,
        color: FUND_MOD[f.source],
      }));

      const current = bd.total - bd.earlier;
      let carryNote: string | undefined;
      if (bd.earlier !== 0 && bd.earlierQuarters.length > 0) {
        const qs = bd.earlierQuarters.join(', ');
        carryNote =
          Math.abs(current) < 1
            ? `carried from ${qs}`
            : `incl. ${formatMoney(bd.earlier)} from ${qs}`;
      }

      out.push({
        name: p.name,
        funding,
        uncontracted: bd.total,
        earlier: bd.earlier,
        type: bd.type,
        carryNote,
      });
    }
    return out.sort((a, b) => Math.abs(b.uncontracted) - Math.abs(a.uncontracted));
  }, [projects, cost, selectedQuarter, lens, knownWo]);

  const sourceRows = useMemo<SummarySourceRow[]>(() => {
    const byLabel = new Map<string, SummarySourceRow>();
    for (const r of rows) {
      for (const f of r.funding) {
        const existing = byLabel.get(f.label);
        if (existing) existing.amount += f.amount;
        else byLabel.set(f.label, { label: f.label, color: f.color, amount: f.amount });
      }
    }
    return [...byLabel.values()].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  }, [rows]);

  const { net, earlier, current } = useMemo(() => summaryTotals(rows), [rows]);
  const hasCredit = rows.some((r) => r.type === 'credit');

  const lensLabel =
    lens.kind === 'pipeline'
      ? 'Pipeline (not yet contracted)'
      : (lensOptions.find((o) => o.value === `wo:${lens.code}`)?.label ?? lens.code);
  const amountHeader =
    (lens.kind === 'pipeline' ? 'Not yet contracted' : `Contracted · ${lens.code}`) +
    ` · ${selectedQuarter}`;
  const totalLabel =
    lens.kind === 'pipeline'
      ? `Total not yet contracted through ${selectedQuarter}`
      : `Total on ${lens.code} through ${selectedQuarter}`;

  const reconNote = (
    <span className="proj-summary__recon">
      In {selectedQuarter}: <span className="num">{formatMoney(current)}</span> · carried from
      earlier quarters: <span className="num">{formatSignedMoney(earlier)}</span>
      {hasCredit ? ' · net of descoped credits' : ''}
    </span>
  );
  const totalCell = (
    <td
      className={
        'proj-summary__amt-col num proj-summary__total' +
        (net < 0 ? ' proj-summary__amt--credit' : '')
      }
    >
      {formatMoney(net)}
    </td>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      className="projects-summary-modal"
      title={
        <span className="proj-summary__title">
          Projects summary
          <span className="proj-summary__scope num">
            {lensLabel} · {selectedQuarter} · {rows.length} project{rows.length === 1 ? '' : 's'}
          </span>
        </span>
      }
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={rows.length === 0}
            onClick={() =>
              downloadCsv(
                csvFilename('Quotations summary', selectedQuarter),
                summaryCsvRows(rows, lensLabel, selectedQuarter),
              )
            }
          >
            <DownloadIcon /> Download CSV
          </Button>
          <Button
            size="sm"
            disabled={rows.length === 0}
            onClick={() => {
              void (async () => {
                const { exportProjectsSummaryImage } = await import('./projectsSummaryImage');
                await exportProjectsSummaryImage({
                  rows,
                  sourceRows,
                  bySource,
                  filterLabel: lensLabel,
                  amountHeader,
                  totalLabel,
                  selectedQuarter,
                });
              })();
            }}
          >
            <DownloadIcon /> Download image
          </Button>
        </>
      }
    >
      <div className="proj-summary">
        <div className="proj-summary__toolbar">
          <div className="proj-summary__lens">
            <span className="proj-summary__lens-label">Show</span>
            <Select
              size="sm"
              value={lensToValue(lens)}
              onChange={(v) => setLens(valueToLens(v))}
              options={lensOptions}
              ariaLabel="Amounts to show"
            />
          </div>
          <Toggle checked={bySource} onChange={setBySource} label="Group by funding source" />
        </div>

        {rows.length === 0 ? (
          <p className="proj-summary__empty">
            No {lens.kind === 'pipeline' ? 'uncontracted pipeline' : lens.code} amounts through{' '}
            {selectedQuarter}.
          </p>
        ) : bySource ? (
          <table className="proj-summary__table">
            <caption className="dm-sr">Amounts by funding source, {lensLabel}</caption>
            <thead>
              <tr>
                <th scope="col">Funding source</th>
                <th scope="col" className="proj-summary__amt-col">
                  {amountHeader}
                </th>
              </tr>
            </thead>
            <tbody>
              {sourceRows.map((s, i) => (
                <tr key={i}>
                  <th scope="row" className="proj-summary__row-h">
                    <span className={`chip chip--${s.color} proj-summary__fund-chip`}>
                      <span className="chip__dot" aria-hidden="true" />
                      {s.label}
                    </span>
                  </th>
                  <td
                    className={
                      'proj-summary__amt-col num' +
                      (s.amount < 0 ? ' proj-summary__amt--credit' : '')
                    }
                  >
                    {formatMoney(s.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>
                  {totalLabel}
                  {reconNote}
                </td>
                {totalCell}
              </tr>
            </tfoot>
          </table>
        ) : (
          <table className="proj-summary__table">
            <caption className="dm-sr">Amounts by project, {lensLabel}</caption>
            <thead>
              <tr>
                <th scope="col">Project</th>
                <th scope="col">Funding</th>
                <th scope="col" className="proj-summary__amt-col">
                  {amountHeader}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <th scope="row" className="proj-summary__name">
                    {r.name}
                  </th>
                  <td>
                    <div className="proj-summary__funding">
                      {r.funding.map((f, j) => (
                        <span className={`chip chip--${f.color} proj-summary__fund-chip`} key={j}>
                          <span className="chip__dot" aria-hidden="true" />
                          {f.label}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td
                    className={
                      'proj-summary__amt-col num' +
                      (r.type === 'credit' ? ' proj-summary__amt--credit' : '')
                    }
                  >
                    <div className="proj-summary__amounts">
                      {r.funding.map((f, j) => (
                        <span className={f.amount === 0 ? 'proj-summary__amt--zero' : ''} key={j}>
                          {formatMoney(f.amount)}
                        </span>
                      ))}
                    </div>
                    {r.carryNote && <div className="proj-summary__carry">{r.carryNote}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2}>
                  {totalLabel}
                  {reconNote}
                </td>
                {totalCell}
              </tr>
            </tfoot>
          </table>
        )}
      </div>
    </Modal>
  );
}

export default ProjectsSummaryDialog;
