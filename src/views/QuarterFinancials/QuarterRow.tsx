import { useMemo, useState } from 'react';
import type { AppState } from '../../domain/types';
import type { QuarterFinancials } from '../../engine';
import { quarterBreakdownByProject, quarterLabel } from '../../engine';
import { MoneyCell } from '../../components/cells';
import { Badge } from '../../components/ui';
import { formatMoney } from '../../lib/format';

export interface QuarterRowProps {
  row: QuarterFinancials;
  data: AppState;
  onCommit: (committed: number) => void;
}

/** Signed euro display with a true minus glyph for debit values. */
function signedMoney(n: number): string {
  return n < 0 ? `−${formatMoney(Math.abs(n))}` : formatMoney(n);
}

/** Credit/debit tone for a signed value (>=0 = credit). */
function toneClass(n: number): string {
  return n >= 0 ? 'qf-num--credit' : 'qf-num--debit';
}

/**
 * One quarter row + its collapsible per-project breakdown. The breakdown costs
 * sum to the quarter `actual` (guaranteed by the engine's full-precision math).
 */
export function QuarterRow({ row, data, onCommit }: QuarterRowProps) {
  const [open, setOpen] = useState(false);

  const projectName = useMemo(() => {
    const map = new Map(data.projects.map((p) => [p.id, p.name]));
    return (id: string) => map.get(id) ?? '(unknown project)';
  }, [data.projects]);

  const breakdown = useMemo(
    () => (open ? quarterBreakdownByProject(row.quarterKey, data) : []),
    [open, row.quarterKey, data],
  );

  const breakdownTotal = breakdown.reduce((s, b) => s + b.cost, 0);
  const label = quarterLabel(row.quarterKey, data.fiscalConfig);
  const creditCarry = row.carryOut >= 0;

  return (
    <>
      <tr className="qf-row" data-quarter={row.quarterKey}>
        <td className="qf-col-quarter">
          <div className="qf-quarter-cell">
            <button
              type="button"
              className="qf-disclosure"
              aria-expanded={open}
              aria-label={open ? `Collapse ${label}` : `Expand ${label}`}
              onClick={() => setOpen((v) => !v)}
            >
              {open ? '▾' : '▸'}
            </button>
            <span className="qf-quarter-label">{label}</span>
          </div>
        </td>
        <td>
          <span className="qf-committed-cell">
            <MoneyCell value={row.committed} onCommit={onCommit} />
          </span>
        </td>
        <td className="qf-num" data-cell="actual">
          {formatMoney(row.actual)}
        </td>
        <td className={'qf-num ' + toneClass(row.variance)} data-cell="variance">
          {signedMoney(row.variance)}
        </td>
        <td className="qf-num" data-cell="carry-in">
          {signedMoney(row.carryIn)}
        </td>
        <td
          className={'qf-num ' + toneClass(row.carryOut)}
          data-cell="carry-out"
        >
          {signedMoney(row.carryOut)}
        </td>
        <td>
          <Badge tone={creditCarry ? 'credit' : 'debit'}>
            {creditCarry ? 'Credit' : 'Debit'}
          </Badge>
        </td>
      </tr>
      {open && (
        <tr className="qf-breakdown" data-breakdown={row.quarterKey}>
          <td colSpan={7}>
            <div className="qf-breakdown__inner">
              <p className="qf-breakdown__title">Per-project actual</p>
              {breakdown.length === 0 ? (
                <p className="qf-breakdown__empty">
                  No project demand in this quarter.
                </p>
              ) : (
                <>
                  <ul className="qf-breakdown__list">
                    {breakdown.map((b) => (
                      <li className="qf-breakdown__item" key={b.projectId}>
                        <span className="qf-breakdown__name">
                          {projectName(b.projectId)}
                        </span>
                        <span className="qf-breakdown__cost">
                          {formatMoney(b.cost)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className="qf-breakdown__total">
                    <span>Total actual</span>
                    <span className="qf-breakdown__cost">
                      {formatMoney(breakdownTotal)}
                    </span>
                  </div>
                </>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

export default QuarterRow;
