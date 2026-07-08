import { nanoid } from 'nanoid';

/** Generate a new unique id for domain entities (resources, projects, rows...). */
export const newId = (): string => nanoid();

/**
 * Return a new array with the item identified by `fromId` moved to sit
 * immediately before the item identified by `toId`. Returns `arr` unchanged
 * (same reference) if either id is missing or they are the same id.
 */
export function reorder<T>(
  arr: T[],
  fromId: string,
  toId: string,
  idOf: (t: T) => string,
): T[] {
  if (fromId === toId) return arr;
  const fromIndex = arr.findIndex((item) => idOf(item) === fromId);
  const toIndex = arr.findIndex((item) => idOf(item) === toId);
  if (fromIndex === -1 || toIndex === -1) return arr;

  const next = arr.slice();
  const [moved] = next.splice(fromIndex, 1);
  // Removing `fromIndex` shifts everything after it left by one, so when the
  // move is forward we need to target one index earlier to land *before* toId.
  const insertAt = fromIndex < toIndex ? toIndex - 1 : toIndex;
  next.splice(insertAt, 0, moved);
  return next;
}
