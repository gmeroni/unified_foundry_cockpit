// One heatmap tile, mode-aware. Opaque by design (never .glass) — see cockpit.css.
//
//  - Gap mode: supply−demand, tinted on a DIVERGING scale (deficit red ↔
//    balanced ↔ surplus teal). The signed gap is the hero figure; supply·demand
//    ride underneath.
//  - Demand mode: demand FTE, tinted on a SEQUENTIAL accent ramp keyed to the
//    busiest cell. The FTE is the hero figure.

import type { CSSProperties } from 'react';
import { gapTone, tintBucket } from '../../engine';
import { formatFte } from '../../lib/format';

export type HeatMode = 'gap' | 'demand';

export interface HeatCellProps {
  mode: HeatMode;
  supplyFTE: number;
  demandFTE: number;
  gap: number;
  /** Diverging scale reference (max |gap|), used in gap mode. */
  maxAbs: number;
  /** Sequential scale reference (busiest demand cell), used in demand mode. */
  maxDemand: number;
}

/** Explicit +/- sign; formatFte already carries the '-' for negatives. */
function signed(n: number): string {
  const formatted = formatFte(n);
  return n > 0 ? `+${formatted}` : formatted;
}

/** At or above this intensity the fill is saturated enough that on-surface text
 * no longer clears AA — flip to the on-solid pairing. */
const STRONG_TINT_THRESHOLD = 0.7;

export function HeatCell({ mode, supplyFTE, demandFTE, gap, maxAbs, maxDemand }: HeatCellProps) {
  if (mode === 'demand') {
    const intensity = maxDemand > 0 ? Math.min(1, demandFTE / maxDemand) : 0;
    const empty = demandFTE <= 0;
    const strong = intensity >= STRONG_TINT_THRESHOLD;
    const style = { '--tint': String(intensity) } as CSSProperties;
    const classes = [
      'heat-cell',
      'heat-cell--demand',
      empty ? 'heat-cell--empty' : '',
      strong ? 'heat-cell--strong' : '',
    ]
      .filter(Boolean)
      .join(' ');
    return (
      <div
        className={classes}
        style={style}
        title={`demand ${formatFte(demandFTE)} FTE · supply ${formatFte(supplyFTE)}`}
      >
        <span className="heat-cell__figure num">{formatFte(demandFTE)}</span>
        <span className="heat-cell__unit">FTE</span>
      </div>
    );
  }

  // gap mode
  const tone = gapTone(gap);
  const intensity = tintBucket(gap, maxAbs);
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
      <span className="heat-cell__figure num">{signed(gap)}</span>
      <span className="heat-cell__sd num">
        <span className="heat-cell__sd-tag">S</span>
        {formatFte(supplyFTE)}
        <span className="heat-cell__sd-sep">·</span>
        <span className="heat-cell__sd-tag">D</span>
        {formatFte(demandFTE)}
      </span>
    </div>
  );
}

export default HeatCell;
