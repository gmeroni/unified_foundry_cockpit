import type { FiscalConfig } from '../../domain/types';
import type { QuarterFinancials } from '../../engine';
import { quarterLabel } from '../../engine';
import { formatMoney } from '../../lib/format';

export interface CarryoverStripProps {
  rows: QuarterFinancials[];
  fiscalConfig: FiscalConfig;
}

/** Signed money: prepend a minus only; formatMoney already handles the value. */
function signedMoney(n: number): string {
  if (n < 0) return `−${formatMoney(Math.abs(n))}`;
  return formatMoney(n);
}

/**
 * Horizontal running-balance sequence: one node per quarter showing its
 * carry-out, tinted credit (>=0) or debit (<0). No chart library.
 */
export function CarryoverStrip({ rows, fiscalConfig }: CarryoverStripProps) {
  return (
    <div className="qf-strip" aria-label="Running carryover by quarter">
      <div className="qf-strip__label">Running carryover</div>
      <div className="qf-strip__track">
        {rows.map((r, i) => {
          const credit = r.carryOut >= 0;
          return (
            <div key={r.quarterKey} style={{ display: 'contents' }}>
              {i > 0 && (
                <span className="qf-strip__sep" aria-hidden="true">
                  →
                </span>
              )}
              <div
                className={
                  'qf-strip__node ' +
                  (credit ? 'qf-strip__node--credit' : 'qf-strip__node--debit')
                }
                title={quarterLabel(r.quarterKey, fiscalConfig)}
              >
                <span className="qf-strip__q">
                  {quarterLabel(r.quarterKey, fiscalConfig)}
                </span>
                <span
                  className={
                    'qf-strip__val ' +
                    (credit ? 'qf-num--credit' : 'qf-num--debit')
                  }
                >
                  {signedMoney(r.carryOut)}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default CarryoverStrip;
