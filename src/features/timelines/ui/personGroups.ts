/**
 * Pure grouping for the people pickers: people by area (area order, then a
 * trailing "No area"), filtered by what was typed, inactive people kept only when
 * they are currently chosen.
 */

import type { TlArea, TlPerson } from '@/domain/timelines';

export interface PersonGroup {
  id: string;
  name: string;
  people: TlPerson[];
}

export function groupPeople(
  people: ReadonlyMap<string, TlPerson>,
  areas: readonly TlArea[],
  query: string,
  keep: ReadonlySet<string>,
): PersonGroup[] {
  const q = query.trim().toLowerCase();
  const match = (p: TlPerson): boolean =>
    (p.active || keep.has(p.id)) &&
    (q === '' || p.name.toLowerCase().includes(q) || (p.fullName ?? '').toLowerCase().includes(q));
  const sorted = [...people.values()].filter(match).sort((a, b) => a.name.localeCompare(b.name));
  const out: PersonGroup[] = [];
  for (const area of [...areas].sort((a, b) => a.position - b.position)) {
    const list = sorted.filter((p) => p.areaId === area.id);
    if (list.length > 0) out.push({ id: area.id, name: area.name, people: list });
  }
  const known = new Set(areas.map((a) => a.id));
  const rest = sorted.filter((p) => p.areaId === null || !known.has(p.areaId));
  if (rest.length > 0) out.push({ id: '', name: 'No area', people: rest });
  return out;
}

/** Tri-state of an area row given the selected ids. */
export function areaState(group: PersonGroup, selected: ReadonlySet<string>): boolean | 'mixed' {
  const n = group.people.filter((p) => selected.has(p.id)).length;
  return n === 0 ? false : n === group.people.length ? true : 'mixed';
}

/** The selection after toggling an area row: all on unless all are on already. */
export function toggleArea(group: PersonGroup, selected: readonly string[]): string[] {
  const set = new Set(selected);
  const all = group.people.every((p) => set.has(p.id));
  for (const p of group.people) {
    if (all) set.delete(p.id);
    else set.add(p.id);
  }
  return [...set];
}
