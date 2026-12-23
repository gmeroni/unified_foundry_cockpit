// Which Work Orders a project sits on, across the quarters it spans.
//
// A project's contract state is PER QUARTER (`woByQuarter`; absent = pipeline),
// so "which WO is this project on" has no single answer — it has a sequence.
// The collapsed Quotations card answers it with one chip: the distinct
// codes in the order the quarters run, so a project that moves from one Work
// Order to the next reads "WO04 › WO05", not a code repeated per quarter.
//
// ONLY THE PROJECT'S OWN QUARTERS COUNT. `woByQuarter` can hold a key for a
// quarter the project no longer spans (a shift leaves it alone on purpose, see
// archiveAndShift.test.tsx), and the card's quarter chips already iterate the
// spanned quarters. Reading the map's own keys would put a code in the WO chip
// that no quarter chip beside it can account for.

import type { Project } from '@/domain/types';
import { woFor } from '../../derive/project';

export interface ProjectWoSummary {
  /** Distinct WO codes in first-seen quarter order. Empty = all pipeline. */
  codes: string[];
  /** The spanned quarters with no WO, in order — the uncontracted tail. */
  pipelineQuarters: string[];
}

/**
 * @param quarters the project's spanned quarters, chronological
 *   (`projectQuarters`, or `projectEstimateSplit().quarters`).
 */
export function projectWoSummary(
  project: Pick<Project, 'woByQuarter'>,
  quarters: readonly string[],
): ProjectWoSummary {
  const codes: string[] = [];
  const pipelineQuarters: string[] = [];
  for (const quarter of quarters) {
    const code = woFor(project, quarter);
    if (code === null) pipelineQuarters.push(quarter);
    else if (!codes.includes(code)) codes.push(code);
  }
  return { codes, pipelineQuarters };
}
