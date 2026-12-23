// Small roll-up helpers shared by the grids, so the two rules they encode are
// written down once instead of nine times.

import type { MonthKey } from '@/domain/types';

/** A skill/month cell as every roll-up sees it. */
interface FteCell {
  skillProfileId: string;
  monthKey: MonthKey;
  fte: number;
}

/** The composite key the views index skill-month cells by. */
export const skillMonthKey = (skillProfileId: string, monthKey: MonthKey): string =>
  `${skillProfileId}|${monthKey}`;

/** The same index, keeping only the FTE — what most consumers actually want. */
export function indexFteBySkillMonth(cells: ReadonlyArray<FteCell>): Map<string, number> {
  const map = new Map<string, number>();
  for (const cell of cells) map.set(skillMonthKey(cell.skillProfileId, cell.monthKey), cell.fte);
  return map;
}

// FTE is a RATE, not a quantity: it SUMS across skills within a month and
// AVERAGES across months. Several call sites re-derived that rule, each with its
// own `|| 1` (or ternary) divide-by-zero guard. The helper below returns 0 for
// an empty month list rather than dividing by zero.

/** Average over `months` of a per-month value. */
export function averageOverMonths(
  months: ReadonlyArray<MonthKey>,
  valueOf: (month: MonthKey) => number,
): number {
  if (months.length === 0) return 0;
  let total = 0;
  for (const month of months) total += valueOf(month);
  return total / months.length;
}
