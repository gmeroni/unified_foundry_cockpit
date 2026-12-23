// Small pure rules of the board frame, in one file so one test file walks them:
// unique board names, how many filters are on, where "New item" goes, which
// sentence a failed load gets, how a Shift-dates request becomes a store call.

import type { TlFilter, TlTree } from '@/features/timelines/engine';
import type { TimelinesFailure } from '@/features/timelines/state';
import { plural } from '../ui/toastModel';

/** A board's new name made unique among the others: a duplicate gets " (2)", then " (3)". */
export function uniqueBoardName(name: string, others: readonly string[]): string {
  const taken = new Set(others.map((n) => n.trim().toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  for (let n = 2; ; n += 1) {
    const candidate = `${name} (${n})`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

/** How many separate filters are on (search, owners, co-owners, statuses, each column). */
export function filterFacetCount(f: TlFilter): number {
  let n = 0;
  if ((f.text ?? '').trim() !== '') n += 1;
  if ((f.owners?.length ?? 0) > 0) n += 1;
  if ((f.coOwners?.length ?? 0) > 0) n += 1;
  if ((f.statuses?.length ?? 0) > 0) n += 1;
  for (const v of Object.values(f.columns ?? {})) if (v.length > 0) n += 1;
  return n;
}

export interface NewItemTarget {
  parentId: string | null;
  level: 1 | 2;
}

/**
 * Where "New item" adds: at the end of the focused row's group, else of the last
 * group; with no group at all it adds the first group (an item needs one).
 */
export function newItemTarget(tree: TlTree, focusedId: string | null): NewItemTarget {
  const groups = tree.order.filter((r) => r.level === 1);
  if (groups.length === 0) return { parentId: null, level: 1 };
  const focused = focusedId ? tree.byId.get(focusedId) : undefined;
  if (focused) {
    const root =
      focused.level === 1 ? focused : tree.ancestorsOf(focused.id).find((a) => a.level === 1);
    if (root) return { parentId: root.id, level: 2 };
  }
  return { parentId: groups[groups.length - 1].id, level: 2 };
}

export interface LoadFailureCopy {
  message: string;
  action: 'retry' | 'sign-in' | 'back';
}

/** The sentence and action for a board that did not load (design.md §11.8). */
export function loadFailureCopy(failure: TimelinesFailure | null): LoadFailureCopy {
  switch (failure?.code) {
    case 'unauthenticated':
      return {
        message: 'Your session ended. Sign in again to open this board.',
        action: 'sign-in',
      };
    case 'forbidden':
      return {
        message: 'You do not have access to this board. Ask an admin for Project Planning access.',
        action: 'back',
      };
    case 'not-found':
      return {
        message: 'This board does not exist, or it was deleted more than 30 days ago.',
        action: 'back',
      };
    case 'unavailable':
      return {
        message:
          'Project Planning is briefly unavailable. Nothing you saved is affected. Retry in a minute.',
        action: 'retry',
      };
    case 'server':
    case 'too-large':
    case 'invalid':
      return {
        message:
          'This board did not load: the server reported an error. Nothing you saved is affected. Retry, and tell the Project Planning admin if it keeps failing.',
        action: 'retry',
      };
    default:
      return {
        message:
          'This board did not load: the connection dropped. Nothing you saved is affected. Check the connection and retry.',
        action: 'retry',
      };
  }
}

/** "Shifted 3 rows by 2 working days." for the Shift dates toast. */
export function shiftMessage(rows: number, days: number): string {
  return `Shifted ${plural(rows, 'row')} by ${plural(Math.abs(days), 'working day')}.`;
}

/** The signed working-day shift a Shift-dates form asks for; null when out of 1..365. */
export function shiftRequest(amount: number, direction: 'later' | 'earlier'): number | null {
  if (!Number.isInteger(amount) || amount < 1 || amount > 365) return null;
  return direction === 'later' ? amount : -amount;
}

/** Working-week checkboxes (Monday = bit 0) as a mask, and back. */
export function maskFromDays(days: readonly boolean[]): number {
  return days.reduce((m, on, i) => (on ? m | (1 << i) : m), 0);
}
export function daysFromMask(mask: number): boolean[] {
  return Array.from({ length: 7 }, (_, i) => (mask & (1 << i)) !== 0);
}

/** Effort in tenths of a man-day from a typed MD figure; null for empty, NaN when invalid. */
export function tenthsFromMd(text: string): number | null {
  const t = text.trim();
  if (t === '') return null;
  const n = Number(t.replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) return Number.NaN;
  return Math.round(n * 10);
}
export function mdFromTenths(tenths: number | null): string {
  return tenths === null ? '' : String(tenths / 10);
}
