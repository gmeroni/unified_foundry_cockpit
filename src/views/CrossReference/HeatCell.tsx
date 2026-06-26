import type { CSSProperties } from 'react';
import type { GapCell } from '../../engine';
import { formatFte } from '../../lib/format';
import { gapTone, tintIntensity } from './gap';

export interface HeatCellProps {
  cell: GapCell;
  /** largest |gap| across the visible set, for tint scaling */
  maxAbsGap: number;
}

function signed(n: number): string {
  return n > 0 ? `+${formatFte(n)}` : formatFte(n);
}

/** One heatmap cell: supply / demand on top, signed gap below, tinted by gap. */
export function HeatCell({ cell, maxAbsGap }: HeatCellProps) {
  const tone = gapTone(cell.gap);
  const tint = tintIntensity(cell.gap, maxAbsGap);
  const style = { '--cr-tint': String(tint) } as CSSProperties;
  const title = `supply ${formatFte(cell.supplyFTE)}, demand ${formatFte(
    cell.demandFTE,
  )}, gap ${signed(cell.gap)}`;

  return (
    <div className={`cr-cell cr-cell--${tone}`} style={style} title={title}>
      <span className="cr-cell__sd">
        {formatFte(cell.supplyFTE)} / {formatFte(cell.demandFTE)}
      </span>
      <span className="cr-cell__gap">{signed(cell.gap)}</span>
    </div>
  );
}

export default HeatCell;
