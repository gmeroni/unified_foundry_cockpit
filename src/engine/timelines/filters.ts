// Which rows the table and Gantt show. A filter matches LEAVES; a container is
// shown because something under it matches, and its roll-up numbers are
// recomputed from the matching leaves (derive.ts `visible`).
//
//   * A leaf matches when EVERY active criterion matches: text (a
//     case-insensitive substring of the name, '#<num>', the owner's or
//     co-owner's name, or a tag), owners and coOwners (by person id; '' stands
//     for "unassigned"), statuses (the derived status; 'late' matches a late
//     leaf whatever its status) and the per-column value filters.
//   * COLUMN VALUES are strings, taken by columnValues() so the UI that lists
//     the choices and the engine that applies them cannot disagree: owner and
//     coOwner the person id ('' none), status, start and end the ISO date ('' none),
//     pct the rounded integer, effort the tenths, tags one value per tag
//     (lower-cased; '' when there are none). A row matches a column when ANY of
//     its values is allowed. An unknown column key is ignored.
//   * COLLAPSE is ignored while a filter is active (a match inside a collapsed
//     group must be findable); with no filter, rows under a collapsed ancestor
//     are hidden.

import type { TlPerson, TlRow, TlStatus } from '@/domain/timelines';
import type { TlDerived } from './derive';
import type { TlTree } from './tree';

export interface TlFilter {
  text?: string;
  owners?: string[];
  coOwners?: string[];
  statuses?: (TlStatus | 'late')[];
  columns?: Record<string, string[]>;
}

export function isFilterActive(f: TlFilter): boolean {
  return (
    (f.text ?? '').trim() !== '' ||
    (f.owners?.length ?? 0) > 0 ||
    (f.coOwners?.length ?? 0) > 0 ||
    (f.statuses?.length ?? 0) > 0 ||
    Object.values(f.columns ?? {}).some((v) => v.length > 0)
  );
}

/** The strings a row shows in a filterable column; [] for a key that has none. */
export function columnValues(row: TlRow, d: TlDerived, key: string): string[] {
  switch (key) {
    case 'owner':
      return [row.ownerId ?? ''];
    case 'coOwner':
      return [row.coOwnerId ?? ''];
    case 'status':
      return [d.status];
    case 'start':
      return [d.start ?? ''];
    case 'end':
      return [d.end ?? ''];
    case 'pct':
      return [String(Math.round(d.pct))];
    case 'effort':
      return [d.effortTenths === null ? '' : String(d.effortTenths)];
    case 'tags': {
      const tags = row.tags.map((t) => t.trim().toLowerCase()).filter((t) => t !== '');
      return tags.length > 0 ? tags : [''];
    }
    default:
      return [];
  }
}

export function leafMatches(
  row: TlRow,
  d: TlDerived,
  f: TlFilter,
  people: Map<string, TlPerson>,
): boolean {
  const text = (f.text ?? '').trim().toLowerCase();
  if (text !== '') {
    const hay = [
      row.name,
      `#${row.num}`,
      people.get(row.ownerId ?? '')?.name ?? '',
      people.get(row.coOwnerId ?? '')?.name ?? '',
      ...row.tags,
    ];
    if (!hay.some((h) => h.toLowerCase().includes(text))) return false;
  }
  if (f.owners && f.owners.length > 0 && !f.owners.includes(row.ownerId ?? '')) return false;
  if (f.coOwners && f.coOwners.length > 0 && !f.coOwners.includes(row.coOwnerId ?? '')) {
    return false;
  }
  if (f.statuses && f.statuses.length > 0) {
    if (!f.statuses.includes(d.status) && !(d.late && f.statuses.includes('late'))) return false;
  }
  for (const [key, allowed] of Object.entries(f.columns ?? {})) {
    if (allowed.length === 0) continue;
    const values = columnValues(row, d, key);
    if (values.length === 0) continue;
    const ok = new Set(allowed.map((a) => a.toLowerCase()));
    if (!values.some((v) => ok.has(v.toLowerCase()))) return false;
  }
  return true;
}

export function visibleRows(
  tree: TlTree,
  derived: Map<string, TlDerived>,
  f: TlFilter,
  collapsed: ReadonlySet<string>,
  people: Map<string, TlPerson>,
): TlRow[] {
  if (isFilterActive(f)) {
    const matches = (row: TlRow): boolean => {
      const d = derived.get(row.id);
      return d !== undefined && leafMatches(row, d, f, people);
    };
    return tree.order.filter((row) =>
      tree.isLeaf(row.id) ? matches(row) : tree.leavesOf(row.id).some(matches),
    );
  }
  return tree.order.filter((row) => !tree.ancestorsOf(row.id).some((a) => collapsed.has(a.id)));
}
