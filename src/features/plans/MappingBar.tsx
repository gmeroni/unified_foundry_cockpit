'use client';

// The Mapping view's docked bar: confirm a rule, or undo a change. Sticky to the
// foot of the map column, not a modal: the map stays visible, and the dashed
// preview line is in it.
//
// CONFIRM FOR CONNECTING, UNDO FOR UNLINKING. A rule rewrites what Burn counts,
// now and in every later extract, so the editor sees what it does ("9 stories,
// 71 SP ... Atlas Ledger goes from 372 to 443 SP routed") BEFORE it is stored.
// Removing a rule returns to a state the editor already knew, so it applies at
// once and the bar offers Undo. Saving offers Undo too.
//
// FOCUS: the confirm bar opens with focus on Save (the view mounts it keyed by
// tag and target, so a second drop re-focuses). The undo bar takes no focus: it
// is a status line, and focus has already gone back to the row.

import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui';
import type { ConnectPreview } from './mappingModel';

export function ConfirmBar({
  preview,
  onSave,
  onCancel,
}: {
  preview: ConnectPreview;
  onSave: () => void;
  onCancel: () => void;
}) {
  const save = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    save.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="mp-bar" role="group" aria-label="Confirm tag rule">
      <p className="mp-bar__t">
        {preview.headline}
        <small>{preview.detail}</small>
      </p>
      <div className="mp-bar__a">
        <Button ref={save} size="sm" onClick={onSave}>
          Save rule
        </Button>
        <Button variant="secondary" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

export function UndoBar({
  text,
  onUndo,
  onDismiss,
}: {
  text: string;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="mp-bar" role="status">
      <p className="mp-bar__t">{text}</p>
      <div className="mp-bar__a">
        <Button variant="secondary" size="sm" onClick={onUndo}>
          Undo
        </Button>
        <Button variant="secondary" size="sm" onClick={onDismiss} aria-label="Dismiss">
          Dismiss
        </Button>
      </div>
    </div>
  );
}
