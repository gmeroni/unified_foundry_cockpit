/**
 * What a ColumnFilterMenu lists for one column: the distinct values of the
 * board's leaves (unfiltered, so the list does not shrink as you tick), with
 * counts and display text, ordered the way the column reads. Also the sentence
 * that names the active filters for the filtered-empty state and the print
 * header (Board/printModel.ts), by column label, never by raw key.
 *
 * VALUES COME FROM THE ENGINE'S `columnValues`, so the list and the filter that
 * applies it cannot disagree. Status adds "Late", which the engine matches
 * through `filter.statuses`, so the status menu reads and writes that list.
 */

import { TL_STATUSES, TL_STATUS_LABEL } from '@/domain/timelines';
import type { TlPerson, TlRow } from '@/domain/timelines';
import { columnValues, formatDate } from '@/features/timelines/engine';
import type { DateFormat, TlDerived, TlFilter, TlTree } from '@/features/timelines/engine';
import type { ColumnKey } from '@/features/timelines/state';
import type { FilterValue } from '../ui/filterMenu';
import { COLUMNS, COLUMN_BY_KEY, formatEffort } from './columns';

function textFor(
  col: ColumnKey,
  value: string,
  people: ReadonlyMap<string, TlPerson>,
  format: DateFormat,
): string {
  if (value === '') return 'No value';
  switch (col) {
    case 'owner':
    case 'coOwner':
      return people.get(value)?.name ?? 'Former user';
    case 'status':
      return value === 'late' ? 'Late' : TL_STATUS_LABEL[value as keyof typeof TL_STATUS_LABEL];
    case 'start':
    case 'end':
      return formatDate(value, format);
    case 'pct':
      return `${value}%`;
    case 'effort':
      return `${formatEffort(Number(value))} MD`;
    default:
      return value;
  }
}

export function filterValuesFor(
  col: ColumnKey,
  tree: TlTree,
  derived: ReadonlyMap<string, TlDerived>,
  people: ReadonlyMap<string, TlPerson>,
  format: DateFormat,
): FilterValue[] {
  const counts = new Map<string, number>();
  const bump = (v: string): void => {
    counts.set(v, (counts.get(v) ?? 0) + 1);
  };
  const rows: TlRow[] = tree.order.filter((r) => r.level > 1 && tree.isLeaf(r.id));
  for (const row of rows) {
    const d = derived.get(row.id);
    if (!d) continue;
    for (const v of columnValues(row, d, col)) bump(v);
    if (col === 'status' && d.late) bump('late');
  }
  if (col === 'status') {
    for (const s of TL_STATUSES) if (!counts.has(s)) counts.set(s, 0);
    if (!counts.has('late')) counts.set('late', 0);
  }
  const out: FilterValue[] = [...counts].map(([value, count]) => ({
    value,
    count,
    text: textFor(col, value, people, format),
  }));
  const rank = (v: string): number => {
    const i = (TL_STATUSES as readonly string[]).indexOf(v);
    return i >= 0 ? i : 99;
  };
  out.sort((a, b) => {
    if (a.value === '' || b.value === '') return a.value === '' ? 1 : -1;
    switch (col) {
      case 'status':
        return rank(a.value) - rank(b.value);
      case 'start':
      case 'end':
        return a.value < b.value ? -1 : a.value > b.value ? 1 : 0;
      case 'pct':
      case 'effort':
        return Number(a.value) - Number(b.value);
      default:
        return a.text.localeCompare(b.text);
    }
  });
  return out;
}

export interface FilterSummaryOptions {
  /** Between two filters; " \u00b7 " by default. */
  separator?: string;
  /** How date values read; the person's format. "dmy2" (the default preference) when omitted. */
  dateFormat?: DateFormat;
}

/**
 * One phrase per active filter, in a fixed order (search, owner, co-owner, status,
 * then column filters in catalogue order), each named by its column LABEL and its
 * values as the filter menu shows them: "Effort MD: 3 MD", never "effort: 30".
 */
export function filterParts(
  filter: TlFilter,
  people: ReadonlyMap<string, TlPerson>,
  dateFormat: DateFormat = 'dmy2',
): string[] {
  const names = (ids: string[]): string =>
    ids.map((id) => (id === '' ? 'No owner' : (people.get(id)?.name ?? 'Former user'))).join(', ');
  const parts: string[] = [];
  if ((filter.text ?? '').trim() !== '') parts.push(`Search: \u201c${filter.text?.trim()}\u201d`);
  if (filter.owners?.length) parts.push(`Owner: ${names(filter.owners)}`);
  if (filter.coOwners?.length) parts.push(`Co-owner: ${names(filter.coOwners)}`);
  if (filter.statuses?.length) {
    parts.push(
      `Status: ${filter.statuses.map((s) => (s === 'late' ? 'Late' : TL_STATUS_LABEL[s])).join(', ')}`,
    );
  }
  const cols = Object.entries(filter.columns ?? {}).filter(([, v]) => v.length > 0);
  const rank = (k: string): number => {
    const i = COLUMNS.findIndex((c) => c.key === k);
    return i >= 0 ? i : COLUMNS.length;
  };
  cols.sort(([a], [b]) => rank(a) - rank(b));
  for (const [k, v] of cols) {
    const def = COLUMN_BY_KEY.get(k as ColumnKey);
    const label = def?.label ?? k;
    const text = def ? v.map((x) => textFor(def.key, x, people, dateFormat)) : v;
    parts.push(`${label}: ${text.join(', ')}`);
  }
  return parts;
}

/** "Owner: Person A \u00b7 Status: Late" for the filtered-empty state. */
export function filterSummary(
  filter: TlFilter,
  people: ReadonlyMap<string, TlPerson>,
  opts: FilterSummaryOptions = {},
): string {
  return filterParts(filter, people, opts.dateFormat).join(opts.separator ?? ' \u00b7 ');
}
