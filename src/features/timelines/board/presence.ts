// Presence on a board (RQ-0022), as the toolbar and the table draw it: pure, so
// the initials and the overflow rule are tested without React.
//
// INITIALS, NAME ON HOVER (owner decision 2026-12-24): the toolbar stays narrow.
// At most PRESENCE_MAX_CHIPS chips, then one "+n" chip naming the rest. Names
// are the activity log's (db/timelines.ts actorDisplayName), never an address.
// No per-person colour: status owns colour on a board (design.md §11).

import type { TlPresence } from '@/domain/timelines';

export const PRESENCE_MAX_CHIPS = 4;

/** "Bob Ray" -> "BR", "Cher" -> "CH", "" -> "?". First and last word. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const first = words[0]!;
  if (words.length === 1) return first.slice(0, 2).toUpperCase();
  return (first[0]! + words[words.length - 1]![0]!).toUpperCase();
}

export interface PresenceChip {
  initials: string;
  name: string;
}

export interface PresenceChips {
  shown: PresenceChip[];
  /** How many more people than chips; 0 when everyone fits. */
  more: number;
  /** The names behind "+n", for its tooltip. */
  moreNames: string[];
  /** The sentence a screen reader hears; '' when nobody else is here. */
  label: string;
}

export function presenceChips(
  people: readonly TlPresence[],
  max: number = PRESENCE_MAX_CHIPS,
): PresenceChips {
  const all = people.map((p) => ({ initials: initialsOf(p.name), name: p.name }));
  const fit = Math.min(all.length, max);
  const rest = all.slice(fit);
  return {
    shown: all.slice(0, fit),
    more: rest.length,
    moreNames: rest.map((p) => p.name),
    label: all.length === 0 ? '' : `Also on this plan: ${all.map((p) => p.name).join(', ')}`,
  };
}

/** Row id -> the people who have it selected, for the table's row badge. */
export function presenceByRow(people: readonly TlPresence[]): Map<string, PresenceChip[]> {
  const out = new Map<string, PresenceChip[]>();
  for (const p of people) {
    for (const id of p.rowIds) {
      const list = out.get(id) ?? [];
      list.push({ initials: initialsOf(p.name), name: p.name });
      out.set(id, list);
    }
  }
  return out;
}

/** The row badge's accessible name: "Bob Ray is on this task", "Bob Ray and Cat Doe are ...". */
export function onTaskLabel(people: readonly PresenceChip[]): string {
  const names = people.map((p) => p.name);
  if (names.length <= 1) return `${names[0] ?? ''} is on this task`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} are on this task`;
}
