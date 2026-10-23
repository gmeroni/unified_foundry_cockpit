// Moving one project card within the list it is shown in, and what that does to
// the one order the store keeps.
//
// ONE GLOBAL ORDER, FILTERED BY EACH SECTION — NOT AN ORDER PER SECTION. The
// sections are per QUARTER (projectSections.ts): a project contracted for Q3.26
// with a pipeline Q4.26 tail is under Contracted on one page and Pipeline on the
// next, and it changes section the moment a WO is assigned. A per-section rank
// would need a (project, quarter, section) key, would go stale on every WO
// change, and would make "I put Atlas above Beacon" true in one quarter and
// false in the next. One `manualRank` per project, with every section listing
// its members in that order, keeps a relative placement wherever the two
// projects meet.
//
// So a move is stated against the list the user can SEE and applied to the
// global order: "put A just before B" removes A and re-inserts it immediately
// before B in the full sequence. Projects hidden between them (other sections,
// other quarters, the search) keep their own places relative to everything
// else, which is the least surprising thing a move can do to a list you cannot
// see.
//
// THE MOVE STARTS FROM WHAT IS ON SCREEN. Reordering while the page is sorted
// by Newest means "this order, with that one card moved", so the caller hands in
// the full list sorted by the comparator in force, not by the stored ranks. The
// page then switches to Manual, and the list does not jump.
//
// NOTHING HERE TOUCHES `Project.order`, which is the cost engine's baseline
// walk (src/engine/cost.ts). The result goes to `setManualOrder`, which writes
// `manualRank` and nothing else.
//
// Lowercase .ts and not a helper in a component, for the coverage reason
// roadmapModel.ts gives.

import type { ID } from '@/domain/types';

export type DropEdge = 'before' | 'after';

/**
 * `globalIds` with `movingId` re-inserted immediately before or after
 * `targetId`, or null when the move changes nothing (an unknown id, a project
 * dropped on itself, or on the place it already occupies).
 */
export function moveInOrder(
  globalIds: ReadonlyArray<ID>,
  movingId: ID,
  targetId: ID,
  edge: DropEdge,
): ID[] | null {
  if (movingId === targetId) return null;
  if (!globalIds.includes(movingId) || !globalIds.includes(targetId)) return null;
  const without = globalIds.filter((id) => id !== movingId);
  const at = without.indexOf(targetId) + (edge === 'after' ? 1 : 0);
  const next = [...without.slice(0, at), movingId, ...without.slice(at)];
  return next.every((id, i) => id === globalIds[i]) ? null : next;
}

/**
 * The drop that a one-step keyboard move means within `listIds`, the list the
 * card is shown in: up is "before the card above", down is "after the card
 * below". Null at either end of the list.
 */
export function stepTarget(
  listIds: ReadonlyArray<ID>,
  id: ID,
  delta: -1 | 1,
): { targetId: ID; edge: DropEdge } | null {
  const i = listIds.indexOf(id);
  if (i < 0) return null;
  const targetId = listIds[i + delta];
  if (targetId === undefined) return null;
  return { targetId, edge: delta < 0 ? 'before' : 'after' };
}

/**
 * Which half of a card the pointer is over, from its vertical position. The
 * upper half drops before the card, the lower half after it.
 */
export function edgeAt(clientY: number, rect: { top: number; height: number }): DropEdge {
  return clientY < rect.top + rect.height / 2 ? 'before' : 'after';
}
