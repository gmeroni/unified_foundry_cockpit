// The names of history steps: what "Undo …" in the toolbar and "Undone: …" in
// the toast say (docs/design/2026-12-undo-redo-timelines.md, Labels).
//
// SENTENCE CASE, VERB FIRST, NAMES QUOTED. "Change status of “Design”",
// "Delete 3 rows", "Link “A” to “B”". The toolbar lowers the first letter after
// "Undo"; the toast puts it after "Undone: ". A row with no name is its number,
// as everywhere else on the board.
//
// Computed from the state BEFORE the command (a deleted row still has its name)
// except for creations, which name what they made.

import type { Entities } from './apply';

const FIELD_WORD: Readonly<Record<string, string>> = {
  name: 'name',
  color: 'colour',
  ownerId: 'owner',
  coOwnerId: 'co-owner',
  status: 'status',
  statusOverride: 'status',
  start: 'start date',
  end: 'end date',
  pct: 'progress',
  effortTenths: 'effort',
  milestone: 'milestone',
  tags: 'tags',
  adoId: 'ADO id',
};

function nameOf(e: Entities, id: string): string | null {
  const r = e.rows.get(id) ?? e.trash.get(id);
  if (!r) return null;
  return `\u201c${r.name.trim() === '' ? `#${r.num}` : r.name.trim()}\u201d`;
}

/** "Delete “Design”", "Delete 3 rows", "Move “Design” up". */
export function rowsLabel(e: Entities, verb: string, ids: readonly string[], tail = ''): string {
  const end = tail ? ` ${tail}` : '';
  if (ids.length === 1) {
    const name = nameOf(e, ids[0]);
    return name ? `${verb} ${name}${end}` : `${verb} a row${end}`;
  }
  return `${verb} ${ids.length} rows${end}`;
}

/** "Rename “Design”", "Change status of “Design”", "Set owner on 4 rows", "Edit 4 rows". */
export function fieldsLabel(
  e: Entities,
  ids: readonly string[],
  fields: readonly string[],
): string {
  const words = [...new Set(fields.map((f) => FIELD_WORD[f] ?? 'details'))];
  if (ids.length === 1) {
    const name = nameOf(e, ids[0]) ?? 'a row';
    if (words.length === 1 && words[0] === 'name') return `Rename ${name}`;
    if (words.length === 1) return `Change ${words[0]} of ${name}`;
    return `Edit ${name}`;
  }
  return words.length === 1 ? `Set ${words[0]} on ${ids.length} rows` : `Edit ${ids.length} rows`;
}

/** "Link “A” to “B”", "Remove the link from “A” to “B”". */
export function depLabel(e: Entities, verb: string, predId: string, succId: string): string {
  const from = verb.endsWith('link') ? ' from' : '';
  return `${verb}${from} ${nameOf(e, predId) ?? 'a row'} to ${nameOf(e, succId) ?? 'a row'}`;
}

/** The toolbar's name for a button: "Undo change status of “Design”"; plain "Undo" with no label. */
export function stepName(verb: 'Undo' | 'Redo', label: string | null): string {
  return label ? `${verb} ${label.charAt(0).toLowerCase()}${label.slice(1)}` : verb;
}
