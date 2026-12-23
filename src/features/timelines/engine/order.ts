// Sibling order and sorting. Positions are integers spaced POSITION_STEP apart,
// so inserting between two rows takes the midpoint and almost never renumbers.
//
//   * positionBetween(before, after) is strictly between the two; null means
//     "no integer fits, renumber the siblings". With one side missing it steps
//     POSITION_STEP away from the other; with neither it is POSITION_STEP.
//   * compareValues puts blanks (null, undefined, "") after every value; numbers
//     compare numerically;
//     anything else as text with numeric-aware, accent- and case-insensitive
//     collation, so "Phase 2" sorts before "Phase 10".

export const POSITION_STEP = 1000;

export function positionBetween(before: number | null, after: number | null): number | null {
  if (before === null && after === null) return POSITION_STEP;
  if (before === null) return (after as number) - POSITION_STEP;
  if (after === null) return before + POSITION_STEP;
  if (after - before < 2) return null;
  return before + Math.floor((after - before) / 2);
}

const isBlank = (v: unknown): boolean => v === null || v === undefined || v === '';

export function compareValues(a: unknown, b: unknown): number {
  const ab = isBlank(a);
  const bb = isBlank(b);
  if (ab || bb) return ab && bb ? 0 : ab ? 1 : -1;
  if (typeof a === 'number' && typeof b === 'number') return a < b ? -1 : a > b ? 1 : 0;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}
