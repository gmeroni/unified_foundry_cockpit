/**
 * In-app find: the rules, with no React in them (FindBar.tsx and useFind.ts use it).
 *
 * WHY IT EXISTS. A board of 120 or more entries renders only the rows near the
 * viewport (rowWindow.ts), so the browser's Ctrl+F cannot reach the rest, nor the
 * rows inside a collapsed group. Find searches the board's ROWS (boardRows in
 * rowModel.ts: every row the filter shows, in board order), never the DOM.
 *
 * FIND IS NOT THE TOOLBAR SEARCH. The toolbar search is a filter: it narrows the
 * board to the rows that match. Find hides nothing: it keeps every row where it
 * is and moves a "current match" through them.
 *
 * WHAT IS SEARCHED is what the table shows for a row: its name, "#num", owner and
 * co-owner names, tags, the DevOps id and the status label. Case and diacritics
 * are ignored ("Zoe" finds "Zoë"). Fields are joined with a newline, so a query
 * never matches across two fields.
 */

import { TL_STATUS_LABEL } from '@/domain/timelines';
import type { TlPerson, TlRow } from '@/domain/timelines';
import type { TlDerived } from '@/features/timelines/engine';

/** Lower-case, diacritics removed. Keeps the string's length for the Latin text boards hold. */
export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase();
}

/**
 * Where `needle` occurs in `text`, as the original text's [start, end) ranges.
 * Folding can change a string's length (ligatures, decomposed accents), so the
 * match is made on the folded text and mapped back through a per-character map.
 */
export function foldedRanges(text: string, needle: string): [number, number][] {
  const q = fold(needle.trim());
  if (q === '' || text === '') return [];
  let folded = '';
  const origin: number[] = [];
  let at = 0;
  for (const ch of text) {
    const f = fold(ch);
    for (let k = 0; k < f.length; k += 1) origin.push(at);
    folded += f;
    at += ch.length;
  }
  origin.push(text.length);
  const out: [number, number][] = [];
  let i = 0;
  for (;;) {
    const hit = folded.indexOf(q, i);
    if (hit < 0) break;
    const start = origin[hit]!;
    // The end is the start of the next original character after the match.
    let end = origin[hit + q.length - 1]!;
    end += String.fromCodePoint(text.codePointAt(end) ?? 0x20).length;
    const last = out[out.length - 1];
    if (last && start < last[1]) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
    i = hit + q.length;
  }
  return out;
}

/** `text` cut into plain and matching segments, for <mark>. */
export function findSegments(text: string, needle: string): { text: string; hit: boolean }[] {
  const ranges = foldedRanges(text, needle);
  if (ranges.length === 0) return [{ text, hit: false }];
  const out: { text: string; hit: boolean }[] = [];
  let i = 0;
  for (const [s, e] of ranges) {
    if (s > i) out.push({ text: text.slice(i, s), hit: false });
    out.push({ text: text.slice(s, e), hit: true });
    i = e;
  }
  if (i < text.length) out.push({ text: text.slice(i), hit: false });
  return out;
}

export interface FindIndex {
  /** Row ids in board order. */
  ids: string[];
  /** Folded searchable text per row, parallel to `ids`. */
  hay: string[];
}

/** The searchable fields of a row, as the table shows them. */
export function findFields(
  row: TlRow,
  d: TlDerived,
  people: ReadonlyMap<string, TlPerson>,
): string[] {
  const fields = [row.name, `#${row.num}`];
  const owner = people.get(row.ownerId ?? '')?.name;
  const co = people.get(row.coOwnerId ?? '')?.name;
  if (owner) fields.push(owner);
  if (co) fields.push(co);
  for (const t of row.tags) fields.push(t);
  if (row.adoId !== null) fields.push(String(row.adoId));
  fields.push(TL_STATUS_LABEL[d.status]);
  return fields;
}

export function buildFindIndex(
  rows: readonly { row: TlRow; d: TlDerived }[],
  people: ReadonlyMap<string, TlPerson>,
): FindIndex {
  const ids: string[] = [];
  const hay: string[] = [];
  for (const { row, d } of rows) {
    ids.push(row.id);
    hay.push(fold(findFields(row, d, people).join('\n')));
  }
  return { ids, hay };
}

/** Ids of the rows matching `query`, in board order. A blank query matches nothing. */
export function findMatches(index: FindIndex, query: string): string[] {
  const q = fold(query.trim());
  if (q === '') return [];
  const out: string[] = [];
  for (let i = 0; i < index.hay.length; i += 1) {
    if (index.hay[i]!.includes(q)) out.push(index.ids[i]!);
  }
  return out;
}

/** Step through `count` matches, wrapping at both ends. */
export function stepMatch(current: number, count: number, dir: 1 | -1): number {
  if (count <= 0) return -1;
  if (current < 0) return dir === 1 ? 0 : count - 1;
  return (current + dir + count) % count;
}

/**
 * The first match at or after the row the person was last on, so typing more of
 * a query keeps the view where it is while the match survives. -1 with none.
 */
export function firstFrom(index: FindIndex, matches: readonly string[], anchorId: string | null) {
  if (matches.length === 0) return -1;
  if (anchorId === null) return 0;
  const pos = new Map(index.ids.map((id, i) => [id, i] as const));
  const from = pos.get(anchorId);
  if (from === undefined) return 0;
  const at = matches.findIndex((id) => (pos.get(id) ?? -1) >= from);
  return at < 0 ? 0 : at;
}

/** Collapsed groups (ids) that hide `rowId`, nearest first; [] when it is already visible. */
export function collapsedAncestors(
  rowId: string,
  byId: ReadonlyMap<string, TlRow>,
  collapsed: ReadonlySet<string>,
): string[] {
  const out: string[] = [];
  let at = byId.get(rowId)?.parentId ?? null;
  while (at !== null) {
    if (collapsed.has(at)) out.push(at);
    at = byId.get(at)?.parentId ?? null;
  }
  return out;
}
