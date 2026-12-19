/**
 * Pure selection logic for the column filter menu. A column filter is the list
 * of ALLOWED values; an empty list means "no filter". The menu shows every value
 * ticked when there is no filter, so unticking one produces "all but that one",
 * and ticking the last one back returns to the empty list.
 */

export interface FilterValue {
  value: string;
  text: string;
  count: number;
}

export function effectiveSelection(
  all: readonly string[],
  selected: readonly string[],
): Set<string> {
  return selected.length === 0 ? new Set(all) : new Set(selected);
}

function normalise(all: readonly string[], next: Set<string>): string[] {
  const picked = all.filter((v) => next.has(v));
  return picked.length === all.length ? [] : picked;
}

export function toggleValue(
  all: readonly string[],
  selected: readonly string[],
  value: string,
): string[] {
  const set = effectiveSelection(all, selected);
  if (set.has(value)) set.delete(value);
  else set.add(value);
  // Nothing ticked is not a filter that shows no rows: it falls back to all.
  return set.size === 0 ? [] : normalise(all, set);
}

/** Select all: clears the filter. Deselecting everything is the same list, so it only ever selects. */
export function selectAllState(
  all: readonly string[],
  selected: readonly string[],
): boolean | 'mixed' {
  if (selected.length === 0) return true;
  const n = all.filter((v) => selected.includes(v)).length;
  return n === all.length ? true : n === 0 ? false : 'mixed';
}

export function matchesQuery(v: FilterValue, q: string): boolean {
  const s = q.trim().toLowerCase();
  return s === '' || v.text.toLowerCase().includes(s);
}
