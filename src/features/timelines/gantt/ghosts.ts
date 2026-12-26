// Which dates the Gantt draws as ghost bars. Two sources share one drawing: the
// baseline the person picked, and the version the time machine has picked. A
// version being previewed wins whatever baseline is selected; clearing it brings
// the baseline's ghosts back with no refetch (the store keeps both).

import type { TlBaselineRow } from '@/domain/timelines';
import type { BoardState } from '../state/types';

export interface GhostSource {
  /** What the tooltip names: `Baseline “Kickoff”` or `Version of Mon 15:10`. */
  label: string;
  rows: ReadonlyMap<string, TlBaselineRow>;
}

export function ghostSource(
  s: Pick<BoardState, 'preview' | 'baselineRows' | 'baselines'>,
  baselineId: string | null,
): GhostSource | null {
  if (s.preview !== null) return { label: `Version of ${s.preview.when}`, rows: s.preview.rows };
  if (baselineId === null || s.baselineRows === null) return null;
  const name = s.baselines.find((b) => b.id === baselineId)?.name;
  return {
    label: name === undefined ? 'Baseline' : `Baseline \u201c${name}\u201d`,
    rows: s.baselineRows,
  };
}
