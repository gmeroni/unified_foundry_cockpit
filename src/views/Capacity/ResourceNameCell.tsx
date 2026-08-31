// ResourceNameCell — inline-editable resource name in the T1 capacity grid.
// Reads as plain text until focused/hovered; commits on blur or Enter (Escape
// reverts). Empty / whitespace names are rejected so a row can't lose its label.

import { useEffect, useRef, useState } from 'react';
import type { ID } from '../../domain/types';
import { useStore } from '../../state/store';

export interface ResourceNameCellProps {
  id: ID;
  name: string;
}

export function ResourceNameCell({ id, name }: ResourceNameCellProps) {
  const updateResource = useStore((s) => s.updateResource);
  const [draft, setDraft] = useState(name);
  const inputRef = useRef<HTMLInputElement>(null);

  // Keep the field in sync when the underlying name changes (e.g. undo, import).
  useEffect(() => setDraft(name), [id, name]);

  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== name) {
      updateResource(id, { name: trimmed });
    } else {
      setDraft(name); // reject empties / no-ops, snap back to the stored name
    }
  };

  return (
    <input
      ref={inputRef}
      className="capacity-grid__resource-name"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          inputRef.current?.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setDraft(name);
          inputRef.current?.blur();
        }
      }}
      aria-label={`Rename ${name}`}
      title="Click to rename"
      spellCheck={false}
    />
  );
}

export default ResourceNameCell;
