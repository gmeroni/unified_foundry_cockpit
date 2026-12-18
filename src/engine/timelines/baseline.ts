// Variance of a row against a saved baseline, for the ghost-bar marker and its
// tooltip. Only the END is compared: the date a row finishes is the one a
// stakeholder was promised.
//
//   * endDeltaDays is workdays(baseline end, current end): positive when the
//     row now finishes later. It is null when either side has no end or there
//     is no baseline for the row.
//   * state: delayed when later, ahead when earlier, on-track when equal, null
//     when there is nothing to compare.

import { MON_TO_FRI } from '@/domain/timelines';
import type { TlBaselineRow } from '@/domain/timelines';
import { toDay, workdays } from './calendar';
import type { TlDerived } from './derive';

export function variance(
  current: TlDerived,
  base: TlBaselineRow | undefined,
  mask: number = MON_TO_FRI,
): { endDeltaDays: number | null; state: 'on-track' | 'delayed' | 'ahead' | null } {
  if (!base || base.end === null || current.end === null) {
    return { endDeltaDays: null, state: null };
  }
  const delta = workdays(toDay(base.end), toDay(current.end), mask);
  return { endDeltaDays: delta, state: delta > 0 ? 'delayed' : delta < 0 ? 'ahead' : 'on-track' };
}
