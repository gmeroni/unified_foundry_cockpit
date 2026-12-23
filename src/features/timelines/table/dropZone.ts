/**
 * Row drag geometry and rules (design.md section 5.8), pure.
 *
 * ZONES: the pointer's position inside the target row decides where the dragged
 * row lands: the top 28% above it, the bottom 28% below it (as the first child
 * when the target is expanded with children), the middle inside it.
 *
 * RESOLUTION turns a zone into the store's `moveRow` target and says whether the
 * drop is a no-op (no marker), refused (depth, or into itself) or fine. Nothing
 * here moves a row; the store applies its own rules again when the drop happens.
 */

import type { TlLevel, TlRow } from '@/domain/timelines';
import type { TlTree } from '@/features/timelines/engine';

export type DropZone = 'above' | 'inside' | 'below';

export function dropZone(offsetY: number, height: number): DropZone {
  const f = height <= 0 ? 0.5 : offsetY / height;
  return f < 0.28 ? 'above' : f > 0.72 ? 'below' : 'inside';
}

export interface DropTarget {
  parentId: string | null;
  level: TlLevel;
  beforeId: string | null | undefined;
}

export type DropResolution =
  | { kind: 'ok'; target: DropTarget; zone: DropZone }
  | { kind: 'noop' }
  | { kind: 'refused'; reason: string };

export const DEPTH_REFUSAL = 'Items go three levels deep at most. Outdent it first.';

function subtreeHeight(tree: TlTree, row: TlRow): number {
  let h = 0;
  for (const d of tree.descendantsOf(row.id)) h = Math.max(h, d.level - row.level);
  return h;
}

function siblingsOf(tree: TlTree, parentId: string | null): TlRow[] {
  return tree.children.get(parentId) ?? [];
}

export function resolveDrop(
  tree: TlTree,
  draggedId: string,
  targetId: string,
  zone: DropZone,
  targetExpanded: boolean,
): DropResolution {
  const dragged = tree.byId.get(draggedId);
  const target = tree.byId.get(targetId);
  if (!dragged || !target) return { kind: 'noop' };
  if (draggedId === targetId) return { kind: 'noop' };
  const inSubtree = (id: string | null): boolean =>
    id !== null && (id === draggedId || tree.descendantsOf(draggedId).some((d) => d.id === id));
  if (inSubtree(targetId))
    return { kind: 'refused', reason: 'A row cannot be moved inside itself.' };

  let parentId: string | null;
  let level: TlLevel;
  let beforeId: string | null | undefined;

  if (zone === 'inside' || (zone === 'below' && targetExpanded && !tree.isLeaf(target.id))) {
    parentId = target.id;
    level = (target.level + 1) as TlLevel;
    const kids = siblingsOf(tree, target.id).filter((k) => k.id !== draggedId);
    beforeId = zone === 'below' ? (kids[0]?.id ?? null) : undefined;
  } else if (zone === 'above') {
    parentId = target.parentId;
    level = target.level;
    beforeId = target.id;
  } else {
    parentId = target.parentId;
    level = target.level;
    const sibs = siblingsOf(tree, parentId).filter((s) => s.id !== draggedId);
    const i = sibs.findIndex((s) => s.id === target.id);
    beforeId = sibs[i + 1]?.id ?? null;
  }

  if (level > 3 || level + subtreeHeight(tree, dragged) > 3) {
    return { kind: 'refused', reason: DEPTH_REFUSAL };
  }
  if (inSubtree(parentId))
    return { kind: 'refused', reason: 'A row cannot be moved inside itself.' };

  // No-op: dropping where the row already sits.
  if (parentId === dragged.parentId && level === dragged.level) {
    const sibs = siblingsOf(tree, parentId);
    const i = sibs.findIndex((s) => s.id === draggedId);
    const next = sibs[i + 1]?.id ?? null;
    const after = beforeId === undefined ? null : beforeId;
    if (after === next) return { kind: 'noop' };
  }
  return { kind: 'ok', target: { parentId, level, beforeId }, zone };
}
