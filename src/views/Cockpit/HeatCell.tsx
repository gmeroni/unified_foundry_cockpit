// One heatmap cell: supply/demand roll-up tinted by how far off-balance the
// skill-month is. Opaque by design (never .glass) — see cockpit.css.

import type { CSSProperties } from 'react';
import { gapTone, tintIntensity } from '../../engine';
import { formatFte } from '../../lib/format';

export interface HeatCellProps {
  supplyFTE: number;
  demandFTE: number;
  gap: number;
  maxAbs: number;
}

/** Explicit +/- sign; formatFte already carries the '-' for negatives. */
function signed(n: number): string {
  const formatted = formatFte(n);
  return n > 0 ? `+${formatted}` : formatted;
}

/** Above this tint strength the solid color is dark/bright enough that the
 * on-surface text color no longer clears AA — flip to the on-solid pairing. */
const STRONG_TINT_THRESHOLD = 0.5;

export function HeatCell({ supplyFTE, demandFTE, gap, maxAbs }: HeatCellProps) {
  const tone = gapTone(gap);
  const intensity = tintIntensity(gap, maxAbs);
  const strong = tone !== 'neutral' && intensity >= STRONG_TINT_THRESHOLD;

  const style = { '--tint': String(intensity) } as CSSProperties;
  const classes = ['heat-cell', `heat-cell--${tone}`, strong ? 'heat-cell--strong' : '']
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={classes}
      style={style}
      title={`supply ${formatFte(supplyFTE)} · demand ${formatFte(demandFTE)} · gap ${signed(gap)}`}
    >
      <span className="heat-cell__gap num">{signed(gap)}</span>
      <span className="heat-cell__sd num">
        {formatFte(supplyFTE)} / {formatFte(demandFTE)}
      </span>
    </div>
  );
}

export default HeatCell;
