// ResourceNameCell — inline-editable resource name in the T1 capacity grid.
// Reads as plain text until focused/hovered; commits on blur or Enter (Escape
// reverts). Empty / whitespace names are rejected so a row can't lose its label.

import { memo } from 'react';
import type { ID } from '@/domain/types';
import { useStore } from '@/state/store';
import { useCommittedDraft } from '@/lib/useCommittedDraft';

export interface ResourceNameCellProps {
  id: ID;
  name: string;
}

function ResourceNameCellImpl({ id, name }: ResourceNameCellProps) {
  const updateResource = useStore((s) => s.updateResource);
  // Rejecting an empty name by returning null snaps the field back to the
  // stored one — the same guard the hand-rolled version had.
  const { inputProps } = useCommittedDraft<string>({
    value: name,
    toDraft: (v) => v,
    parse: (d) => {
      const trimmed = d.trim();
      return trimmed.length > 0 ? trimmed : null;
    },
    onCommit: (next) => updateResource(id, { name: next }),
  });

  return (
    <input
      className="capacity-grid__resource-name"
      {...inputProps}
      aria-label={`Rename ${name}`}
      title="Click to rename"
      spellCheck={false}
    />
  );
}

/**
 * Memoized on the two primitives it renders from, so editing one resource's
 * name doesn't re-render every other row's cell.
 */
export const ResourceNameCell = memo(ResourceNameCellImpl);

export default ResourceNameCell;
