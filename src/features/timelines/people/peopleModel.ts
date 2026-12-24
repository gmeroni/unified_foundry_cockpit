// Pure model of the people directory: grouping by area, search, and where each
// person is used. No React.
//
// USAGE COUNTS COME FROM THE PORTFOLIO FEED (every live board's light rows), the
// only place that sees all boards at once. A person is "used in" a row when they
// are its owner or co-owner (counted once if both), and a board when they own a
// row on it or are one of its UF Key Contacts (any role; a board counts once).
// Deleting a person reassigns exactly those references.

import { keyContactsOf } from '@/domain/timelines';
import type { TlArea, TlKeyContactField, TlPerson } from '@/domain/timelines';

export interface UsageRow {
  boardId: string;
  ownerId: string | null;
  coOwnerId: string | null;
}

export type UsageBoard = { id: string } & Record<TlKeyContactField, string | null>;

export interface Usage {
  owner: number;
  coOwner: number;
  /** Rows where the person is owner or co-owner (once per row). */
  rows: number;
  /** Boards holding at least one such row, or naming the person as a key contact. */
  boards: number;
  /** Boards naming the person as a key contact, in one role or several. */
  contact: number;
}

const EMPTY: Usage = { owner: 0, coOwner: 0, rows: 0, boards: 0, contact: 0 };

export function usageCounts(
  rows: readonly UsageRow[],
  boards: readonly UsageBoard[],
): Map<string, Usage> {
  const out = new Map<string, Usage>();
  const boardSets = new Map<string, Set<string>>();
  const get = (id: string): Usage => {
    let u = out.get(id);
    if (!u) {
      u = { ...EMPTY };
      out.set(id, u);
    }
    return u;
  };
  const touch = (id: string, boardId: string): void => {
    const s = boardSets.get(id);
    if (s) s.add(boardId);
    else boardSets.set(id, new Set([boardId]));
  };
  for (const r of rows) {
    if (r.ownerId) {
      get(r.ownerId).owner += 1;
      touch(r.ownerId, r.boardId);
    }
    if (r.coOwnerId) {
      get(r.coOwnerId).coOwner += 1;
      touch(r.coOwnerId, r.boardId);
    }
    const ids = new Set([r.ownerId, r.coOwnerId].filter((x): x is string => !!x));
    for (const id of ids) get(id).rows += 1;
  }
  for (const b of boards) {
    for (const id of new Set(keyContactsOf(b).map((c) => c.personId))) {
      get(id).contact += 1;
      touch(id, b.id);
    }
  }
  for (const [id, s] of boardSets) get(id).boards = s.size;
  return out;
}

export const usageOf = (m: ReadonlyMap<string, Usage>, id: string): Usage => m.get(id) ?? EMPTY;

/** "14 rows · 3 boards", "1 row · 1 board", "0 rows". */
export function usageText(u: Usage): string {
  const rows = `${u.rows} ${u.rows === 1 ? 'row' : 'rows'}`;
  if (u.boards === 0) return rows;
  return `${rows} · ${u.boards} ${u.boards === 1 ? 'board' : 'boards'}`;
}

export interface PersonGroup {
  /** null is "No area", always last. */
  area: TlArea | null;
  people: TlPerson[];
}

const byName = (a: TlPerson, b: TlPerson): number =>
  a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });

export function matchesQuery(p: TlPerson, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (needle === '') return true;
  return [p.name, p.fullName ?? '', p.role ?? ''].some((s) => s.toLowerCase().includes(needle));
}

/**
 * People grouped by area (area order, then name). Areas with no match are
 * omitted while searching but kept (empty) otherwise, so a new area shows up.
 * A person whose area no longer exists falls under "No area".
 */
export function groupPeople(
  people: Iterable<TlPerson>,
  areas: readonly TlArea[],
  query = '',
): PersonGroup[] {
  const known = new Set(areas.map((a) => a.id));
  const searching = query.trim() !== '';
  const list = [...people].filter((p) => matchesQuery(p, query));
  const groups: PersonGroup[] = [...areas]
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name))
    .map((area) => ({
      area,
      people: list.filter((p) => p.areaId === area.id).sort(byName),
    }));
  const none = list.filter((p) => p.areaId === null || !known.has(p.areaId)).sort(byName);
  groups.push({ area: null, people: none });
  return groups
    .filter((g) => !searching || g.people.length > 0)
    .filter((g) => g.area !== null || g.people.length > 0);
}

export const COLOUR_NAMES: readonly { token: string; label: string }[] = [
  { token: 'tl-group-1', label: 'Blue' },
  { token: 'tl-group-2', label: 'Brown' },
  { token: 'tl-group-3', label: 'Teal' },
  { token: 'tl-group-4', label: 'Plum' },
  { token: 'tl-group-5', label: 'Green' },
  { token: 'tl-group-6', label: 'Cyan' },
  { token: 'tl-group-7', label: 'Olive' },
  { token: 'tl-group-8', label: 'Slate' },
];

export function peopleHeading(people: number, areas: number): string {
  // "across 0 areas" reads as a fault; a workspace with no areas has simply not made one.
  if (areas === 0) return `${people} ${people === 1 ? 'person' : 'people'}, no areas yet`;
  return `${people} ${people === 1 ? 'person' : 'people'} across ${areas} ${areas === 1 ? 'area' : 'areas'}`;
}

/** The delete-person dialog body (design §11.7). */
export function deleteBody(name: string, u: Usage): string {
  const a = `${u.owner} ${u.owner === 1 ? 'row' : 'rows'}`;
  const b = `${u.coOwner} ${u.coOwner === 1 ? 'row' : 'rows'}`;
  const c = `${u.contact} ${u.contact === 1 ? 'board' : 'boards'}`;
  return `${name} is owner on ${a}, co-owner on ${b} and key contact on ${c}.`;
}
