/**
 * The store's half of the write scope: refuse, before it is committed, an edit
 * this person could not save.
 *
 * WHY THE STORE AND NOT ONLY THE SERVER. db/api.ts is the boundary: it measures
 * every PUT against the stored snapshot and refuses a change outside the
 * caller's pages. But autosave sends the WHOLE snapshot, so a refused change
 * kept in the store would be in every later PUT too, and every later save --
 * including the ones the person may make -- would be refused for it. Stopping
 * the edit here keeps the store saveable. Same rule, same function
 * (src/state/pageOwnership.ts), so the two cannot disagree.
 *
 * DISARMED UNTIL THE SERVER SAYS WHO THIS IS. The cockpit layout passes the
 * page grants down (app/app-tree.tsx arms it), and nothing is refused before
 * then; a test that never arms it sees the store it always had.
 *
 * ADOPTING THE SERVER'S SNAPSHOT IS NOT AN EDIT. The boot read and a remote
 * adoption replace the whole dataset with what is already stored; persistence
 * wraps those in `withoutScope`, because measuring them against the old local
 * copy would refuse the server's own data.
 */

import type { PageGrants } from '../domain/pages.ts';
import type { AppState } from '../domain/types.ts';
import {
  changeUnits,
  editsEverySnapshotPage,
  refusalSentence,
  refusedUnits,
} from './pageOwnership.ts';

let grants: PageGrants | null = null;
let bypass = 0;
const listeners = new Set<(message: string) => void>();

/** Arm the scope with this person's grants, or disarm it with `null`. */
export function setWriteScope(next: PageGrants | null): void {
  grants = next;
}

/** Run `fn` with the scope lifted: for adopting the server's own snapshot. */
export function withoutScope<T>(fn: () => T): T {
  bypass += 1;
  try {
    return fn();
  } finally {
    bypass -= 1;
  }
}

/** Hear about refused edits (persistence turns them into the save line's message). */
export function onWriteRefused(listener: (message: string) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The refusal for committing `next` over `prev`, or null when it may go ahead.
 * Calls the listeners when it refuses.
 */
export function refuseWrite(prev: AppState, next: AppState): string | null {
  if (grants === null || bypass > 0 || prev === next) return null;
  if (editsEverySnapshotPage(grants)) return null;
  const refused = refusedUnits(changeUnits(prev, next), grants);
  if (refused.length === 0) return null;
  const message = refusalSentence(refused, 'It was not made.');
  for (const listener of listeners) listener(message);
  return message;
}
