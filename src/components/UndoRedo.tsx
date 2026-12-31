'use client';

// Undo / Redo for the Financials workspace: two icon buttons in the cockpit's
// top bar and the keyboard shortcuts. The history itself is src/state/history.ts;
// docs/design/2026-12-undo-redo-financials.md is the design.
//
// MOUNTED BY AppShell ONLY, so Project Planning (its own shell, its own op-based
// undo) never hears these keys.
//
// aria-disabled, NOT disabled. Undoing down to an empty stack with the button
// focused would otherwise drop focus to <body> on the very press that emptied
// it. The button stays focusable and ignores activation while it is set
// (Modern Web Guidance, toolbar). The name carries the next step, so a
// screen-reader user hears what will be undone before pressing; `title` repeats
// the name for pointer users, adding no description to read twice.
//
// THE SHORTCUTS LEAVE EDITABLE FIELDS ALONE. Ctrl+Z in a text input is the
// field's own text undo, and a grid cell commits on every change, so taking the
// key there would undo a whole store step from under a half-typed value.
// Likewise inside a dialog (the edit it is about has not happened yet), during
// IME composition, and when someone else already handled the key.

import { useEffect, useSyncExternalStore } from 'react';
import { historyCommand } from './historyKeys';
import { RedoIcon, UndoIcon, useToast } from './ui';
import {
  getHistorySnapshot,
  getServerHistorySnapshot,
  redo,
  subscribeHistory,
  undo,
} from '@/state/history';

function isApple(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

export function UndoRedo() {
  const history = useSyncExternalStore(
    subscribeHistory,
    getHistorySnapshot,
    getServerHistorySnapshot,
  );
  const toast = useToast();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const command = historyCommand(event);
      if (!command) return;
      event.preventDefault();
      if (command === 'undo') undo();
      else redo();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const redoKeys = isApple() ? '⌘⇧Z' : 'Ctrl+Shift+Z';
    const undoKeys = isApple() ? '⌘Z' : 'Ctrl+Z';
    return subscribeHistory((event) => {
      if (!event) return;
      // The toast region is the polite live region: undo changes figures the
      // user is not focused on, so without it a screen-reader user hears nothing.
      if (event.kind === 'undone') {
        toast.show(`Undone: ${event.label}. Redo with ${redoKeys}.`, 'info');
      } else if (event.kind === 'redone') {
        toast.show(`Redone: ${event.label}. Undo with ${undoKeys}.`, 'info');
      } else if (event.kind === 'cleared' && event.reason === 'diverged') {
        toast.show(
          'Could not undo: the plan changed outside the undo history, so the history was cleared.',
          'info',
        );
      }
      // 'refused' by the write scope already has its banner (app/save-refusal.tsx);
      // 'cleared' by a remote adoption is said by PersistenceStatus.
    });
  }, [toast]);

  const undoName = history.undoLabel ? `Undo: ${history.undoLabel}` : 'Undo (nothing to undo)';
  const redoName = history.redoLabel ? `Redo: ${history.redoLabel}` : 'Redo (nothing to redo)';

  return (
    <div className="topnav__history" role="group" aria-label="Edit history">
      <button
        type="button"
        className="topnav__icon"
        aria-label={undoName}
        title={undoName}
        aria-disabled={!history.canUndo}
        aria-keyshortcuts="Control+Z Meta+Z"
        onClick={() => {
          if (history.canUndo) undo();
        }}
      >
        <UndoIcon />
      </button>
      <button
        type="button"
        className="topnav__icon"
        aria-label={redoName}
        title={redoName}
        aria-disabled={!history.canRedo}
        aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y"
        onClick={() => {
          if (history.canRedo) redo();
        }}
      >
        <RedoIcon />
      </button>
    </div>
  );
}
